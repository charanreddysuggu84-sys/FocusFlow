'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./load');

const { FF } = load();
const TODAY = '2027-01-01';
const task = (extra) => ({ id: 'a', plannedDate: '2026-12-31', dueDate: '2026-12-31', rolloverCount: 0, completed: false, ...extra });
const make = (tasks, autoRollover = true) => ({ settings: { autoRollover }, tasks });

test('unfinished work moves to today across a year boundary; due date stays', () => {
  const state = make([task()]);
  assert.deepEqual(plain(FF.rollover.apply(state, TODAY)), ['a']);
  assert.equal(state.tasks[0].plannedDate, TODAY);
  assert.equal(state.tasks[0].dueDate, '2026-12-31');
  assert.equal(state.tasks[0].rolloverCount, 1);
});

test('running twice on the same day changes nothing', () => {
  const state = make([task()]);
  FF.rollover.apply(state, TODAY);
  assert.equal(FF.rollover.apply(state, TODAY).length, 0);
  assert.equal(state.tasks[0].rolloverCount, 1);
});

test('completed, future, today and unscheduled tasks stay put', () => {
  const state = make([
    task({ completed: true }),
    task({ plannedDate: '2027-01-05' }),
    task({ plannedDate: TODAY }),
    task({ plannedDate: '' })
  ]);
  assert.equal(FF.rollover.apply(state, TODAY).length, 0);
});

test('can be switched off', () => {
  assert.equal(FF.rollover.apply(make([task()], false), TODAY).length, 0);
});

test('postpone and the stuck threshold', () => {
  const t = task({ rolloverCount: 3, plannedDate: TODAY });
  assert.equal(FF.rollover.isStuck(t), true);
  FF.rollover.postpone(t, TODAY);
  assert.equal(t.plannedDate, '2027-01-02');
});

test('the IST day, not the UTC day, decides what is overdue', () => {
  // 00:30 IST on 1 Jan is still 31 Dec in UTC.
  const today = FF.utils.localDateOf('2026-12-31T19:00:00.000Z');
  assert.equal(today, TODAY);
  assert.equal(FF.rollover.apply(make([task()]), today).length, 1);
});
