/**
 * Reversible state changes. Each returns an undo function that takes the
 * *current* state, so changes made after the action are never overwritten.
 */
(function (global) {
  'use strict';

  const FF = (global.FocusFlow = global.FocusFlow || {});

  /** Remove items of state[key] matching `match`. */
  function removeWhere(state, key, match) {
    const removed = [];
    state[key].forEach((item, index) => {
      if (match(item)) removed.push({ item, index });
    });
    state[key] = state[key].filter((item) => !match(item));

    return {
      count: removed.length,
      items: removed.map((r) => r.item),
      undo(current) {
        removed.forEach(({ item, index }) => {
          if (current[key].some((other) => other.id === item.id)) return;
          current[key].splice(Math.min(index, current[key].length), 0, item);
        });
      }
    };
  }

  /** Delete a subject and move everything that pointed at it to another one. */
  function removeSubject(state, subjectId) {
    const fallback = state.subjects.find((s) => s.id !== subjectId);
    if (!fallback) return false;
    state.subjects = state.subjects.filter((s) => s.id !== subjectId);
    [state.tasks, state.notes, state.sessions].forEach((list) => {
      list.forEach((item) => {
        if (item.subjectId === subjectId) item.subjectId = fallback.id;
      });
    });
    return true;
  }

  /**
   * Record a finished focus session once, even if two tabs both finish it.
   * Also clears the active session. Returns false for a duplicate.
   */
  function logSession(state, done, fallbackSubjectId) {
    state.activeFocus = null;
    const id = `ses_${done.id}`;
    if (state.sessions.some((s) => s.id === id)) return false;
    state.sessions.push({
      id,
      durationMinutes: done.durationMinutes,
      subjectId: done.subjectId || fallbackSubjectId,
      taskId: done.taskId || null,
      mode: 'focus',
      completedAt: done.completedAt
    });
    return true;
  }

  FF.actions = { removeWhere, removeSubject, logSession };
})(window);
