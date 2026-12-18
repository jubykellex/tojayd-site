'use strict';
// F3: a refused integration run must skip every test cleanly (no TypeError noise), still exit non-zero, and never open a connection.
// The dummy URL below carries the production Neon endpoint id, so urlRefusal() refuses it BEFORE any connection is made. It is not a real credential.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const path = require('path');

const FILE = path.join(__dirname, 'integration', 'settlement.pg.test.js');
const DUMMY_PROD_URL = 'postgresql://dummy:dummy@ep-flat-waterfall-bjy3lw1r-pooler.eu-west-2.aws.neon.tech/tojayd';

function runRefused(extraEnv) {
  const env = Object.assign({}, process.env, { TEST_DATABASE_URL: DUMMY_PROD_URL, TEST_DB_BRANCH_OK: '1' }, extraEnv);
  delete env.NODE_TEST_CONTEXT;   // run as a fresh top-level test process, not as a subtest of this one
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', FILE], { env, encoding: 'utf8', timeout: 30000 });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

test('production URL refusal: says REFUSING, skips every test, no TypeError, exits non-zero', () => {
  const { status, out } = runRefused({});
  assert.match(out, /REFUSING to run/);
  assert.doesNotMatch(out, /TypeError/);
  assert.doesNotMatch(out, /Cannot read properties/);
  assert.match(out, /skipped 22\b/, 'all 22 tests are skipped');
  // The only failure is the file itself, marked failed by its non-zero exit code; no individual test fails or passes.
  assert.match(out, /pass 0\b/);
  assert.match(out, /fail 1\b/);
  const failed = (out.match(/^✖ .*$/gm) || []).filter(l => !/^✖ (\S*settlement\.pg\.test\.js|failing tests:)/.test(l));
  assert.deepEqual(failed, [], 'no individual test is reported as failed');
  assert.notEqual(status, 0, 'a refused run must exit non-zero');
  assert.ok(!out.includes('dummy:dummy'), 'the URL is never printed');
});

test('production URL refusal also holds when DATABASE_URL equals TEST_DATABASE_URL', () => {
  const { status, out } = runRefused({ DATABASE_URL: DUMMY_PROD_URL });
  assert.match(out, /REFUSING to run/);
  assert.doesNotMatch(out, /TypeError/);
  assert.notEqual(status, 0);
});
