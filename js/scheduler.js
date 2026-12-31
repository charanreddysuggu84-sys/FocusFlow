/** Time blocks: validation and rule-based task ranking. Pure functions. */
(function (global) {
  'use strict';

  const FF = (global.FocusFlow = global.FocusFlow || {});
  const { addDaysISO } = FF.utils;
  const { isDate, isTime, LEVELS, CONTEXTS } = FF.schema;

  const PRIORITY_SCORE = { high: 30, medium: 20, low: 10 };

  const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  const blockMinutes = (block) => minutesOf(block.end) - minutesOf(block.start);
  const blocksOn = (state, date) =>
    state.timeBlocks.filter((b) => b.date === date).sort((a, b) => a.start.localeCompare(b.start));

  /** Returns a list of problems; empty means the block can be added. */
  function validateBlock(state, block) {
    if (!isDate(block.date)) return ['Pick a valid date.'];
    if (!isTime(block.start) || !isTime(block.end)) return ['Enter start and end times.'];
    if (block.end <= block.start) return ['End time must be after start time (same day).'];
    if (!LEVELS.includes(block.energy) || !CONTEXTS.includes(block.context)) return ['Pick energy and context.'];
    const clash = blocksOn(state, block.date).find(
      (b) => b.id !== block.id && block.start < b.end && b.start < block.end
    );
    return clash ? [`Overlaps the ${clash.start}–${clash.end} block.`] : [];
  }

  /**
   * Rank open tasks for a block.
   * Hard rules: context must match; a task never needs more energy than the block has.
   */
  function suggest(state, block, limit = 3) {
    const taken = new Set(
      blocksOn(state, block.date).filter((b) => b.id !== block.id).map((b) => b.taskId)
    );
    const soon = addDaysISO(block.date, 2);

    return state.tasks
      .filter(
        (t) =>
          !t.completed &&
          !taken.has(t.id) &&
          (block.context === 'any' || t.context === 'any' || t.context === block.context) &&
          LEVELS.indexOf(t.energy) <= LEVELS.indexOf(block.energy)
      )
      .map((task) => {
        let score = PRIORITY_SCORE[task.priority] || 20;
        const reasons = [`${task.priority} priority`];
        const add = (points, reason) => {
          score += points;
          reasons.push(reason);
        };
        if (task.dueDate && task.dueDate < block.date) add(40, 'overdue');
        else if (task.dueDate === block.date) add(30, 'due this day');
        else if (task.dueDate && task.dueDate <= soon) add(20, 'due soon');
        if (task.plannedDate === block.date) add(15, 'planned this day');
        if (task.energy === block.energy) add(10, 'energy match');
        if (task.estimateMinutes <= blockMinutes(block)) add(10, 'fits');
        if (task.rolloverCount > 0) add(Math.min(task.rolloverCount, 3) * 5, 'carried over');
        return { task, score, reasons };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          (a.task.dueDate || '9999').localeCompare(b.task.dueDate || '9999') ||
          a.task.title.localeCompare(b.task.title)
      )
      .slice(0, limit);
  }

  FF.scheduler = { validateBlock, suggest, blocksOn, blockMinutes };
})(window);
