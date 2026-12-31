'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./load');

const { FF } = load();

function make(t) {
  const events = { saved: [], done: [] };
  const timer = FF.timer.createTimerController({
    onPersist: (data) => events.saved.push(data && plain(data)),
    onComplete: (snap) => events.done.push(plain(snap))
  });
  t.after(() => timer.reset()); // clears the interval
  return { timer, events };
}

test('a paused session survives a reload', (t) => {
  const first = make(t);
  first.timer.setContext('sub', 'task');
  first.timer.start();
  first.timer.pause();
  const saved = first.events.saved.at(-1);
  assert.equal(saved.endsAt, null);

  const second = make(t);
  second.timer.restore(saved);
  const snap = second.timer.getSnapshot();
  assert.equal(snap.taskId, 'task');
  assert.equal(snap.active, true);
  assert.equal(snap.isRunning, false);
  assert.equal(snap.remainingSeconds, saved.pausedRemaining);
});

test('a session that ended while the app was closed completes at its end time', (t) => {
  const { timer, events } = make(t);
  const endsAt = Date.now() - 60000;
  timer.restore({ id: 'f1', taskId: null, subjectId: 's', mode: 'focus', totalSeconds: 1500, endsAt, pausedRemaining: null });
  assert.equal(events.done.length, 1);
  assert.equal(events.done[0].completedAt, new Date(endsAt).toISOString());
  assert.equal(timer.getSnapshot().active, false);
});

test('a finished session is logged only once', () => {
  const state = { sessions: [], activeFocus: {} };
  const done = { id: 'f1', durationMinutes: 25, completedAt: new Date().toISOString() };
  assert.equal(FF.actions.logSession(state, done, 's'), true);
  assert.equal(FF.actions.logSession(state, done, 's'), false);
  assert.equal(state.sessions.length, 1);
  assert.equal(state.activeFocus, null);
});

test('reset clears the saved session', (t) => {
  const { timer, events } = make(t);
  timer.start();
  timer.reset();
  assert.equal(events.saved.at(-1), null);
});
