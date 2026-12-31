'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./load');

const { FF } = load();
const ids = (list) => plain(list.map((x) => x.id));
const make = () => ({ tasks: [{ id: 'a', completed: true }, { id: 'b' }, { id: 'c', completed: true }] });

test('undo restores removed items in their old positions', () => {
  const state = make();
  const result = FF.actions.removeWhere(state, 'tasks', (t) => t.completed);
  assert.deepEqual(ids(state.tasks), ['b']);
  result.undo(state);
  assert.deepEqual(ids(state.tasks), ['a', 'b', 'c']);
});

test('undo keeps tasks added after the removal', () => {
  const state = make();
  const result = FF.actions.removeWhere(state, 'tasks', (t) => t.completed);
  state.tasks.unshift({ id: 'new' });
  result.undo(state);
  assert.ok(ids(state.tasks).includes('new'));
  assert.equal(state.tasks.length, 4);
});

test('undo twice does not duplicate', () => {
  const state = make();
  const result = FF.actions.removeWhere(state, 'tasks', (t) => t.id === 'b');
  result.undo(state);
  result.undo(state);
  assert.equal(state.tasks.length, 3);
});

test('removing a subject reassigns tasks, notes and sessions', () => {
  const state = {
    subjects: [{ id: 'x' }, { id: 'y' }],
    tasks: [{ subjectId: 'x' }], notes: [{ subjectId: 'x' }], sessions: [{ subjectId: 'x' }]
  };
  assert.equal(FF.actions.removeSubject(state, 'x'), true);
  for (const key of ['tasks', 'notes', 'sessions']) assert.equal(state[key][0].subjectId, 'y');
  assert.equal(FF.actions.removeSubject(state, 'y'), false);
});
