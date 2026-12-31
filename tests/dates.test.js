'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load');

const { FF } = load();
// 01:00 IST on 31 Dec is 19:30 UTC on 30 Dec.
const earlyMorning = '2026-12-30T19:30:00.000Z';

test('tests run in IST', () => {
  assert.equal(new Date(earlyMorning).getTimezoneOffset(), -330);
});

test('a timestamp belongs to its local day', () => {
  assert.equal(FF.utils.localDateOf(earlyMorning), '2026-12-31');
  assert.equal(FF.utils.localDateOf('garbage'), '');
});

test('focus minutes, completed tasks and streak use the local day', () => {
  const state = {
    sessions: [{ mode: 'focus', durationMinutes: 25, completedAt: earlyMorning }],
    tasks: [{ completed: true, completedAt: earlyMorning }]
  };
  assert.equal(FF.storage.getFocusMinutesOnDate(state, '2026-12-31'), 25);
  assert.equal(FF.storage.getFocusMinutesOnDate(state, '2026-12-30'), 0);
  assert.equal(FF.storage.getCompletedTasksOnDate(state, '2026-12-31'), 1);
});

test('date arithmetic crosses the year boundary', () => {
  assert.equal(FF.utils.addDaysISO('2026-12-31', 1), '2027-01-01');
});
