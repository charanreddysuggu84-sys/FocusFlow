'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load');

const KEY = 'focusflow_state_v2';
const recoveryKeys = (ls) => ls.keys().filter((k) => k.startsWith('focusflow_recovery_'));

test('corrupt JSON is backed up before anything can overwrite it', () => {
  const raw = '{"tasks":[{"title":"MY REAL TASK"';
  const { FF, localStorage } = load({ [KEY]: raw });
  const state = FF.storage.loadState();
  FF.storage.saveState(state);
  const [backup] = recoveryKeys(localStorage);
  assert.equal(localStorage.getItem(backup), raw);
});

test('a null entry does not crash and the original is backed up', () => {
  const { FF, localStorage } = load({ [KEY]: '{"tasks":[null]}' });
  assert.equal(FF.storage.loadState().tasks.length, 0);
  assert.equal(recoveryKeys(localStorage).length, 1);
});

test('saving is blocked if the backup cannot be written', () => {
  const { FF, localStorage } = load({ [KEY]: 'not json' });
  localStorage.setItem = () => { throw new Error('quota'); };
  const state = FF.storage.loadState();
  delete localStorage.setItem;
  assert.equal(FF.storage.saveState(state), false);
});
