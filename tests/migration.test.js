'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain } = require('./load');

const V1 = 'focusflow_state_v1';
const V2 = 'focusflow_state_v2';
const v1 = JSON.stringify({
  version: 1,
  theme: 'light',
  profile: { name: 'Gayatri', dailyGoalMinutes: 90 },
  subjects: [{ id: 's', name: 'DSA', color: '#22d3ee' }],
  tasks: [{ id: 't', title: 'Trees', subjectId: 's', dueDate: '2026-12-30', priority: 'high', completed: false }],
  notes: [],
  sessions: []
});

test('v1 is migrated to v2 and left untouched', () => {
  const { FF, localStorage } = load({ [V1]: v1 });
  const state = FF.storage.loadState();
  assert.equal(state.version, 2);
  assert.equal(state.profile.name, 'Gayatri');
  assert.equal(state.tasks[0].plannedDate, '2026-12-30');
  assert.equal(state.tasks[0].rolloverCount, 0);
  assert.equal(state.tasks[0].energy, 'medium');
  assert.deepEqual(plain(state.timeBlocks), []);
  assert.equal(localStorage.getItem(V1), v1);
  assert.equal(JSON.parse(localStorage.getItem(V2)).version, 2);
  assert.equal(FF.storage.getNotice(), null);
});

test('migration is stable: loading twice gives the same data', () => {
  const { FF } = load({ [V1]: v1 });
  const first = plain(FF.storage.loadState());
  assert.deepEqual(plain(FF.storage.loadState()), first);
});

test('unknown fields survive', () => {
  const { FF } = load({ [V2]: JSON.stringify({ version: 2, extra: 1, tasks: [{ title: 'x', mine: true }] }) });
  const state = FF.storage.loadState();
  assert.equal(state.extra, 1);
  assert.equal(state.tasks[0].mine, true);
});

test('newer versions are never overwritten', () => {
  const raw = JSON.stringify({ version: 3, tasks: [] });
  const { FF, localStorage } = load({ [V2]: raw });
  const state = FF.storage.loadState();
  assert.equal(FF.storage.getNotice(), 'newer');
  assert.equal(FF.storage.saveState(state), false);
  assert.equal(FF.storage.replaceState(state), false);
  assert.equal(localStorage.getItem(V2), raw);
});

test('corrupt v2 falls back to v1 and keeps a copy', () => {
  const { FF, localStorage } = load({ [V1]: v1, [V2]: '{oops' });
  assert.equal(FF.storage.loadState().profile.name, 'Gayatri');
  assert.equal(FF.storage.getRecoveryEntries()[0].raw, '{oops');
  assert.equal(localStorage.getItem(V2), '{oops');
});

test('import accepts v1 and v2 exports and rejects other input', () => {
  const { FF } = load();
  assert.equal(FF.storage.importJSON(v1).ok, true);
  const exported = JSON.stringify(FF.storage.importJSON(v1).state);
  assert.equal(FF.storage.importJSON(exported).issues.length, 0);
  for (const bad of ['nope', '[]', '{}', '{"tasks":[],"version":9}']) {
    assert.equal(FF.storage.importJSON(bad).ok, false, bad);
  }
});

test('imported values cannot inject CSS or bad dates', () => {
  const { FF } = load();
  const result = FF.storage.importJSON(JSON.stringify({
    tasks: [{ title: 'x', dueDate: '2026-02-30', priority: 'urgent' }],
    subjects: [{ id: 's', name: 'S', color: 'red;background:url(x)' }]
  }));
  assert.equal(result.state.subjects[0].color, '#c4b5fd');
  assert.equal(result.state.tasks[0].dueDate, '');
  assert.equal(result.state.tasks[0].priority, 'medium');
});

test('importing a backup never revives an old timer', () => {
  const { FF } = load();
  const activeFocus = { id: 'f', mode: 'focus', totalSeconds: 1500, endsAt: 1000 };
  const result = FF.storage.importJSON(JSON.stringify({ version: 2, tasks: [], activeFocus }));
  assert.equal(result.state.activeFocus, null);
});

test('replacing data backs up the old copy first', () => {
  const { FF } = load({ [V1]: v1 });
  const state = FF.storage.loadState();
  assert.ok(FF.storage.resetState());
  assert.match(FF.storage.getRecoveryEntries()[0].raw, /Gayatri/);
  assert.equal(state.profile.name, 'Gayatri');
});
