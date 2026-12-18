'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const G = require('../api/_lib/portal/target-guard');

const OK_URL = 'postgres://user:SECRETPW@ep-summer-boat-bj0cc66v.c-2.us-east-1.aws.neon.tech/neondb?sslmode=require';
const POOLED = 'postgres://user:SECRETPW@ep-summer-boat-bj0cc66v-pooler.c-2.us-east-1.aws.neon.tech/neondb';
const PROD = 'postgres://user:SECRETPW@ep-other-prod-12345678.c-2.us-east-1.aws.neon.tech/neondb';

test('allows only branch crm-dev on endpoint ep-summer-boat-bj0cc66v', () => {
  assert.deepEqual(G.assertCrmDevTarget({ CRM_TARGET_BRANCH: 'crm-dev' }, OK_URL), { branch: 'crm-dev', endpoint: 'ep-summer-boat-bj0cc66v' });
  assert.ok(G.assertCrmDevTarget({ CRM_TARGET_BRANCH: 'crm-dev', CRM_DATABASE_URL: POOLED }));
});

test('fails closed: no branch variable, wrong branch, no URL, bad URL, production or unknown host', () => {
  const refuse = (env, url) => assert.throws(() => G.assertCrmDevTarget(env, url), G.TargetGuardError);
  refuse({}, OK_URL);
  refuse({ CRM_TARGET_BRANCH: 'main' }, OK_URL);
  refuse({ CRM_TARGET_BRANCH: 'production' }, OK_URL);
  refuse({ CRM_TARGET_BRANCH: 'crm-dev ' }, OK_URL);
  refuse({ CRM_TARGET_BRANCH: 'crm-dev' }, undefined);
  refuse({ CRM_TARGET_BRANCH: 'crm-dev' }, 'not a url');
  refuse({ CRM_TARGET_BRANCH: 'crm-dev' }, PROD);
  refuse({ CRM_TARGET_BRANCH: 'crm-dev' }, 'postgres://u:p@localhost:5432/db');
  refuse({ CRM_TARGET_BRANCH: 'crm-dev' }, 'postgres://u:p@ep-summer-boat-bj0cc66v.evil.example/db');
  refuse({ CRM_TARGET_BRANCH: 'crm-dev' }, 'postgres://u:p@evil.example/ep-summer-boat-bj0cc66v');
  refuse({ CRM_TARGET_BRANCH: 'crm-dev', DATABASE_URL: PROD });
});

test('error messages never contain the connection string or password', () => {
  try { G.assertCrmDevTarget({ CRM_TARGET_BRANCH: 'crm-dev' }, PROD); assert.fail('should throw'); }
  catch (e) { assert.doesNotMatch(e.message, /SECRETPW|ep-other-prod|postgres:\/\//); }
});

const script = path.join(__dirname, '..', 'scripts', 'migrate-crm-dev.mjs');
const run = (env, args = []) => spawnSync(process.execPath, [script, ...args], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });

test('the migration runner refuses production, an unknown host, a missing branch variable, and prints no secrets', () => {
  for (const env of [{ DATABASE_URL: PROD, CRM_TARGET_BRANCH: 'crm-dev' }, { DATABASE_URL: OK_URL }, { CRM_DATABASE_URL: PROD, CRM_TARGET_BRANCH: 'crm-dev' }, { CRM_TARGET_BRANCH: 'crm-dev' }]) {
    const r = run(env, ['--dry-run']);
    assert.notEqual(r.status, 0, JSON.stringify(Object.keys(env)));
    assert.doesNotMatch(r.stdout + r.stderr, /SECRETPW|postgres:\/\/|ep-other-prod/);
  }
});

test('the migration runner accepts crm-dev on the allowed endpoint (dry run, no connection made)', () => {
  const r = run({ CRM_DATABASE_URL: OK_URL, CRM_TARGET_BRANCH: 'crm-dev' }, ['--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Target OK: branch crm-dev, endpoint ep-summer-boat-bj0cc66v/);
  assert.match(r.stdout, /Dry run/);
  assert.doesNotMatch(r.stdout + r.stderr, /SECRETPW/);
});

test('the migration only adds: no DROP, TRUNCATE, DELETE or ALTER of existing public tables', () => {
  const sql = require('node:fs').readFileSync(path.join(__dirname, '..', 'api/_lib/migrations/001_admin_portal_phase1.sql'), 'utf8').replace(/^\s*--.*$/gm, '');
  assert.doesNotMatch(sql, /\b(DROP|TRUNCATE|DELETE\s+FROM|UPDATE\s)\b/i);
  assert.doesNotMatch(sql, /ALTER\s+TABLE/i);
  assert.doesNotMatch(sql, /public\.bookings/i);
});
