'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseIcs, addNights } = require('../api/_lib/availability');

test('an ICS feed blocks the nights of an event, and the end date is not included', () => {
  const text = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20261224',
    'DTEND;VALUE=DATE:20261226',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'STATUS:CANCELLED',
    'DTSTART;VALUE=DATE:20261228',
    'DTEND;VALUE=DATE:20261230',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\n');
  const events = parseIcs(text);
  assert.equal(events.length, 1);
  const set = new Set();
  addNights(set, events[0].start, events[0].end);
  assert.deepEqual([...set], ['2026-12-24', '2026-12-25']);
});
