'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./load');

const { FF } = load();
const DATE = '2027-01-01';
const task = (id, extra) => ({
  id, title: id, completed: false, priority: 'medium', energy: 'medium', context: 'any',
  estimateMinutes: 25, rolloverCount: 0, dueDate: '2027-01-20', plannedDate: '2027-01-20', ...extra
});
const block = (extra) => ({ id: 'b', date: DATE, start: '09:00', end: '10:00', energy: 'medium', context: 'desk', taskId: null, ...extra });
const names = (list) => plain(list.map((s) => s.task.id));

test('energy and context are hard filters', () => {
  const state = {
    timeBlocks: [],
    tasks: [task('deep', { energy: 'high' }), task('library', { context: 'library' }), task('ok'), task('done', { completed: true })]
  };
  assert.deepEqual(names(FF.scheduler.suggest(state, block())), ['ok']);
});

test('overdue work ranks first and ties are stable', () => {
  const state = { timeBlocks: [], tasks: [task('b'), task('a'), task('late', { dueDate: '2026-12-30', priority: 'low' })] };
  assert.deepEqual(names(FF.scheduler.suggest(state, block())), ['late', 'a', 'b']);
});

test('a task booked in another block that day is not offered again', () => {
  const state = { timeBlocks: [block({ id: 'other', taskId: 'a' })], tasks: [task('a'), task('b')] };
  assert.deepEqual(names(FF.scheduler.suggest(state, block({ start: '11:00', end: '12:00' }))), ['b']);
});

test('block validation: order, overlap, touching edges', () => {
  const state = { timeBlocks: [block({ id: 'x' })] };
  const check = (extra) => FF.scheduler.validateBlock(state, block({ id: 'n', ...extra })).length;
  assert.equal(check({ start: '10:00', end: '11:00' }), 0);
  assert.equal(check({ start: '09:30', end: '10:30' }), 1);
  assert.equal(check({ start: '12:00', end: '11:00' }), 1);
  assert.equal(check({ date: '2027-02-30' }), 1);
});
