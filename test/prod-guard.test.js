'use strict';
// N3: the Postgres integration test must never run against production. These are the pure checks it runs before any write.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const G = require('./integration/prod-guard');

const PROD_EP = 'ep-flat-waterfall-bjy3lw1r', PROD_BR = 'br-icy-bonus-bj0xnowi';
const url = host => 'postgresql://user:pw@' + host + '/db?sslmode=require';

test('refuses when TEST_DATABASE_URL equals DATABASE_URL', () => {
  const u = url('ep-quiet-test-abc123.eu-west-2.aws.neon.tech');
  assert.match(G.urlRefusal(u, u), /DATABASE_URL/);
});
test('refuses a host that contains the production endpoint id, pooled or not', () => {
  assert.match(G.urlRefusal(url(PROD_EP + '.eu-west-2.aws.neon.tech'), undefined), /production/i);
  assert.match(G.urlRefusal(url(PROD_EP + '-pooler.eu-west-2.aws.neon.tech'), undefined), /production/i);
  assert.match(G.urlRefusal(url(PROD_EP.toUpperCase() + '.neon.tech'), undefined), /production/i);
});
test('refuses a URL it cannot parse, and never repeats the URL in the message', () => {
  const bad = 'not a url with secret-token-123';
  const r = G.urlRefusal(bad, undefined);
  assert.ok(r); assert.ok(!r.includes('secret-token-123'));
});
test('accepts a different, parseable URL', () => {
  assert.equal(G.urlRefusal(url('ep-quiet-test-abc123.eu-west-2.aws.neon.tech'), url('ep-other-prod-000.neon.tech')), null);
});
test('refuses when the server reports the production endpoint or branch', () => {
  assert.match(G.serverRefusal({ ep: PROD_EP, br: 'br-other' }, false), /production/i);
  assert.match(G.serverRefusal({ ep: 'ep-other', br: PROD_BR }, false), /production/i);
});
test('refuses when it cannot positively prove the server is not production (no Neon settings)', () => {
  assert.match(G.serverRefusal({ ep: null, br: null }, false), /prove/i);
  assert.match(G.serverRefusal({ ep: '', br: '' }, false), /prove/i);
  assert.match(G.serverRefusal(undefined, false), /prove/i);
});
test('TEST_DB_ALLOW_NON_NEON=1 allows a local Postgres, but never the production ids', () => {
  assert.equal(G.serverRefusal({ ep: null, br: null }, true), null);
  assert.match(G.serverRefusal({ ep: PROD_EP, br: null }, true), /production/i);
});
test('accepts a known throwaway Neon branch', () => {
  assert.equal(G.serverRefusal({ ep: 'ep-quiet-test-abc123', br: 'br-test-branch-1' }, false), null);
});
test('the public-table fingerprint covers the application tables, including booking_pay_refs and site_settings', () => {
  assert.deepEqual(G.FINGERPRINT_TABLES, ['bookings', 'guest_invites', 'booking_pay_refs', 'site_settings']);
});
