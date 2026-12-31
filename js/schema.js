/**
 * FocusFlow schema v2: types, validation and the v1 -> v2 migration.
 * Pure functions only. Unknown fields are preserved.
 *
 * @typedef {'low'|'medium'|'high'} Level
 * @typedef {'any'|'desk'|'library'|'commute'} Context
 * @typedef {Object} Task
 * @property {string} id
 * @property {string} title
 * @property {string} subjectId
 * @property {string} dueDate      Real deadline, YYYY-MM-DD or ''.
 * @property {string} plannedDate  Day you intend to work on it. Rollover moves this.
 * @property {Level} priority
 * @property {boolean} completed
 * @property {?string} completedAt
 * @property {number} rolloverCount
 * @property {Level} energy
 * @property {Context} context
 * @property {number} estimateMinutes
 * @typedef {Object} TimeBlock
 * @property {string} id
 * @property {string} date   YYYY-MM-DD
 * @property {string} start  HH:MM
 * @property {string} end    HH:MM
 * @property {Level} energy
 * @property {Context} context
 * @property {?string} taskId
 * @typedef {Object} ActiveFocus
 * @property {string} id
 * @property {?string} taskId
 * @property {?string} subjectId
 * @property {'focus'|'short'|'long'} mode
 * @property {number} totalSeconds
 * @property {?number} endsAt          Epoch ms while running.
 * @property {?number} pausedRemaining Seconds while paused.
 */
(function (global) {
  'use strict';

  const FF = (global.FocusFlow = global.FocusFlow || {});

  const VERSION = 2;
  const LEVELS = ['low', 'medium', 'high'];
  const CONTEXTS = ['any', 'desk', 'library', 'commute'];
  const MODES = ['focus', 'short', 'long'];

  const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  const isText = (v) => typeof v === 'string';
  const isFilled = (v) => isText(v) && v.trim() !== '';
  const isTime = (v) => isText(v) && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  const isStamp = (v) => isText(v) && !Number.isNaN(Date.parse(v));
  const isColor = (v) => isText(v) && /^#[0-9a-f]{6}$/i.test(v);
  const isDate = (v) => {
    if (!isText(v) || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  };
  const oneOf = (list) => (v) => list.includes(v);
  const intBetween = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;

  /**
   * Turn anything into a valid v2 state.
   * `issues` lists every value that had to be dropped or replaced.
   */
  function normalize(raw, fallback) {
    const issues = [];
    const source = isObject(raw) ? raw : {};
    if (!isObject(raw)) issues.push('root is not an object');

    // Keep a valid value; default a missing one silently; report an invalid one.
    function pick(value, valid, def, label) {
      if (value === undefined || value === null) return def;
      if (valid(value)) return value;
      issues.push(`invalid ${label}`);
      return def;
    }

    function list(key, clean) {
      const value = source[key];
      if (value === undefined) return [];
      if (!Array.isArray(value)) {
        issues.push(`${key} is not a list`);
        return [];
      }
      const seen = new Set();
      const out = [];
      value.forEach((item, index) => {
        const result = isObject(item) ? clean(item) : null;
        if (!result) {
          issues.push(`dropped ${key}[${index}]`);
          return;
        }
        if (!isFilled(result.id)) result.id = `${key}_restored_${index}`;
        if (seen.has(result.id)) {
          issues.push(`duplicate id in ${key}`);
          result.id = `${result.id}_${index}`;
        }
        seen.add(result.id);
        out.push(result);
      });
      return out;
    }

    const subjects = list('subjects', (s) =>
      isFilled(s.name)
        ? { ...s, color: pick(s.color, isColor, '#c4b5fd', 'subject color') }
        : null
    );

    const tasks = list('tasks', (t) => {
      if (!isFilled(t.title)) return null;
      const dueDate = pick(t.dueDate, (v) => v === '' || isDate(v), '', 'dueDate');
      return {
        ...t,
        subjectId: pick(t.subjectId, isText, '', 'subjectId'),
        dueDate,
        plannedDate: pick(t.plannedDate, (v) => v === '' || isDate(v), dueDate, 'plannedDate'),
        priority: pick(t.priority, oneOf(LEVELS), 'medium', 'priority'),
        completed: t.completed === true,
        completedAt: pick(t.completedAt, isStamp, null, 'completedAt'),
        createdAt: pick(t.createdAt, isStamp, new Date(0).toISOString(), 'createdAt'),
        rolloverCount: pick(t.rolloverCount, intBetween(0, 100000), 0, 'rolloverCount'),
        energy: pick(t.energy, oneOf(LEVELS), 'medium', 'energy'),
        context: pick(t.context, oneOf(CONTEXTS), 'any', 'context'),
        estimateMinutes: pick(t.estimateMinutes, intBetween(5, 480), 25, 'estimate')
      };
    });

    const notes = list('notes', (n) => ({
      ...n,
      title: pick(n.title, isText, '', 'note title'),
      body: pick(n.body, isText, '', 'note body'),
      subjectId: pick(n.subjectId, isText, '', 'note subject'),
      pinned: n.pinned === true,
      updatedAt: pick(n.updatedAt, isStamp, new Date(0).toISOString(), 'note date')
    }));

    const sessions = list('sessions', (s) => {
      const minutes = Number(s.durationMinutes);
      if (!(minutes > 0 && minutes <= 1440) || !isStamp(s.completedAt)) return null;
      return {
        ...s,
        durationMinutes: minutes,
        subjectId: pick(s.subjectId, isText, '', 'session subject'),
        taskId: pick(s.taskId, isText, null, 'session task'),
        mode: pick(s.mode, isText, 'focus', 'session mode')
      };
    });

    const timeBlocks = list('timeBlocks', (b) =>
      isDate(b.date) && isTime(b.start) && isTime(b.end) && b.end > b.start
        ? {
            ...b,
            energy: pick(b.energy, oneOf(LEVELS), 'medium', 'block energy'),
            context: pick(b.context, oneOf(CONTEXTS), 'any', 'block context'),
            taskId: pick(b.taskId, isText, null, 'block task')
          }
        : null
    );

    let activeFocus = null;
    const f = source.activeFocus;
    if (f !== undefined && f !== null) {
      const running = isObject(f) && Number.isFinite(f.endsAt);
      const paused = isObject(f) && Number.isFinite(f.pausedRemaining) && f.pausedRemaining > 0;
      if (running !== paused && isFilled(f.id) && MODES.includes(f.mode) && intBetween(60, 10800)(f.totalSeconds)) {
        activeFocus = { ...f, endsAt: running ? f.endsAt : null, pausedRemaining: paused ? f.pausedRemaining : null };
      } else {
        issues.push('invalid activeFocus');
      }
    }

    const profile = isObject(source.profile) ? source.profile : {};
    const settings = isObject(source.settings) ? source.settings : {};
    const goal = Number(profile.dailyGoalMinutes);

    const state = {
      ...source,
      version: VERSION,
      theme: source.theme === 'light' ? 'light' : 'dark',
      profile: {
        ...profile,
        name: isFilled(profile.name) ? profile.name.trim() : fallback.profile.name,
        dailyGoalMinutes: goal >= 15 ? Math.min(600, goal) : 120
      },
      settings: {
        ...settings,
        soundEnabled: settings.soundEnabled !== false,
        autoRollover: settings.autoRollover !== false
      },
      subjects: subjects.length ? subjects : fallback.subjects.map((s) => ({ ...s })),
      tasks,
      notes,
      sessions,
      timeBlocks,
      activeFocus
    };

    return { state, issues };
  }

  /** Is this text a backup we are willing to import? */
  function parseBackup(text, fallback) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch (_) {
      return { ok: false, errors: ['The file is not valid JSON.'] };
    }
    if (!isObject(raw) || !Array.isArray(raw.tasks)) {
      return { ok: false, errors: ['This is not a FocusFlow backup (no task list).'] };
    }
    if (raw.version !== undefined && ![1, VERSION].includes(raw.version)) {
      return { ok: false, errors: [`Unsupported backup version: ${raw.version}.`] };
    }
    const { state, issues } = normalize(raw, fallback);
    return { ok: true, state, issues, errors: [] };
  }

  FF.schema = { VERSION, LEVELS, CONTEXTS, MODES, normalize, parseBackup, isDate, isTime, isObject };
})(window);
