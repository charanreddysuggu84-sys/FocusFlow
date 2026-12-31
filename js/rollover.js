/** Carry unfinished work forward. Moves plannedDate only; dueDate is never changed. */
(function (global) {
  'use strict';

  const FF = (global.FocusFlow = global.FocusFlow || {});
  const { addDaysISO } = FF.utils;

  const STUCK_AFTER = 3;

  /** Mutates state; returns the ids moved. Safe to run repeatedly on one day. */
  function apply(state, today) {
    if (state.settings.autoRollover === false) return [];
    const moved = [];
    state.tasks.forEach((task) => {
      if (task.completed || !task.plannedDate || task.plannedDate >= today) return;
      task.plannedDate = today;
      task.rolloverCount = (task.rolloverCount || 0) + 1;
      moved.push(task.id);
    });
    return moved;
  }

  const carried = (state, today) =>
    state.tasks.filter((t) => !t.completed && t.plannedDate === today && t.rolloverCount > 0);

  const isStuck = (task) => task.rolloverCount >= STUCK_AFTER;

  function postpone(task, today) {
    task.plannedDate = addDaysISO(today, 1);
  }

  FF.rollover = { STUCK_AFTER, apply, carried, isStuck, postpone };
})(window);
