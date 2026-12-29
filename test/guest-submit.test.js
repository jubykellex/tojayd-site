'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const G = require('../api/_lib/guest');
const A = require('../api/_lib/agreement');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(400, 1)]).toString('base64');
const invite = { check_in: '2026-12-29', check_out: '2027-01-01' };
const longInvite = { check_in: '2027-03-01', check_out: '2027-03-29' };

function agree(long) {
  const out = {};
  A.HOUSE_POINTS.forEach((_, i) => { out['a' + (i + 1)] = true; });
  if (long) out.long = true;
  return out;
}
function details(extra) {
  return Object.assign({
    name: 'Ada Testguest', ng: 'yes', dob: '1990-01-15', phone: '+2348000000000',
    email: 'ada.testguest@example.com', address: '1 Fake Street, Lagos', adults: 1, children: 0,
    visitors: 'no', purpose: 'Holiday or visiting family', ecName: 'Kin Test, sister', ecPhone: '+2348000000001',
  }, extra);
}
function submit(d, inv, extra) {
  return G.checkSubmission(Object.assign({ details: d, agree: agree(inv === longInvite), sign: { name: d.name, png: PNG } }, extra), inv || invite);
}

test('a single guest can submit', () => {
  const c = submit(details());
  assert.equal(c.error, undefined);
  assert.equal(c.details.adults, 1);
});

test('a group of 10 is accepted and is not clamped down to 8', () => {
  const c = submit(details({ adults: 10, others: Array.from({ length: 9 }, (_, i) => 'Guest ' + (i + 2)).join('\n') }));
  assert.equal(c.error, undefined);
  assert.equal(c.details.adults, 10);
});

test('8 adults and 2 children is accepted as 10 guests', () => {
  const c = submit(details({ adults: 8, children: 2, others: Array.from({ length: 9 }, (_, i) => 'Guest ' + (i + 2)).join('\n') }));
  assert.equal(c.error, undefined);
  assert.equal(c.details.adults + c.details.children, 10);
});

test('more than 10 guests is rejected rather than silently clamped', () => {
  const c = submit(details({ adults: 11, others: 'Guest Two' }));
  assert.equal(c.error, 'missing');
  assert.equal(c.field, 'adults');
});

test('other guest names are required when more than one person is staying', () => {
  const c = submit(details({ adults: 2 }));
  assert.equal(c.field, 'others');
});

test('10 guests need 9 other names', () => {
  const c = submit(details({ adults: 10, others: 'Guest Two' }));
  assert.equal(c.field, 'others');
  const names = Array.from({ length: 9 }, (_, i) => 'Guest ' + (i + 2)).join('\n');
  assert.equal(submit(details({ adults: 10, others: names })).error, undefined);
});

test('a future date of birth is rejected', () => {
  const c = submit(details({ dob: '2030-01-01' }));
  assert.equal(c.field, 'dob');
});

test('a short phone number is rejected', () => {
  const c = submit(details({ phone: '123' }));
  assert.equal(c.field, 'phone');
});

test('a foreign guest must give a nationality', () => {
  const c = submit(details({ ng: 'no' }));
  assert.equal(c.field, 'nationality');
  const noVisit = submit(details({ ng: 'no', nationality: 'Ghanaian' }));
  assert.equal(noVisit.field, 'been');
  const ok = submit(details({ ng: 'no', nationality: 'Ghanaian', been: 'yes' }));
  assert.equal(ok.error, undefined);
});

test('a long stay needs payer, job and the long-stay tick', () => {
  const missing = submit(details(), longInvite);
  assert.equal(missing.field, 'payer');
  const ok = G.checkSubmission({
    details: details({ payer: 'I am paying myself', job: 'Teacher' }),
    agree: agree(true),
    sign: { name: 'Ada Testguest', png: PNG },
  }, longInvite);
  assert.equal(ok.error, undefined);
});

test('a mismatched sign name is rejected', () => {
  const c = G.checkSubmission({ details: details(), agree: agree(), sign: { name: 'Someone Else', png: PNG } }, invite);
  assert.equal(c.error, 'sign_name');
});

test('a missing signature is rejected', () => {
  const c = G.checkSubmission({ details: details(), agree: agree(), sign: { name: 'Ada Testguest', png: '' } }, invite);
  assert.equal(c.error, 'signature');
});
