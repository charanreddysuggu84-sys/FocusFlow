/**
 * FocusFlow Storage Module
 * Handles localStorage persistence, schema migrations, seed data, and analytics selectors.
 */
(function (global) {
  'use strict';

  const FF = (global.FocusFlow = global.FocusFlow || {});
  const { todayISO, addDaysISO, uid, localDateOf } = FF.utils;

  const { VERSION, normalize, parseBackup, isObject } = FF.schema;

  // v1 is only ever read, so it stays behind as a pre-upgrade backup.
  const LEGACY_KEY = 'focusflow_state_v1';
  const STORAGE_KEY = 'focusflow_state_v2';
  const RECOVERY_PREFIX = 'focusflow_recovery_';

  // True when saving could destroy data we failed to read or back up.
  let writeBlocked = false;
  // 'recovered' | 'repaired' | 'newer' | 'unavailable' | null
  let notice = null;

  const DEFAULT_SUBJECTS = [
    { id: 'sub_cs', name: 'Computer Science', color: '#22d3ee' },
    { id: 'sub_math', name: 'Mathematics', color: '#a78bfa' },
    { id: 'sub_phys', name: 'Physics', color: '#7c3aed' },
    { id: 'sub_lit', name: 'Literature', color: '#38bdf8' },
    { id: 'sub_design', name: 'UI/UX Design', color: '#c4b5fd' }
  ];

  function createSeedState() {
    const today = todayISO();
    const now = Date.now();
    const isoAgo = (hours) => new Date(now - hours * 3600 * 1000).toISOString();
    const daysAgoISO = (days, hour) => {
      const d = new Date();
      d.setDate(d.getDate() - days);
      d.setHours(hour || 14, 0, 0, 0);
      return d.toISOString();
    };

    return {
      version: 1,
      theme: 'dark',
      profile: {
        name: 'Alex',
        dailyGoalMinutes: 120
      },
      settings: {
        soundEnabled: true
      },
      subjects: DEFAULT_SUBJECTS.map((s) => ({ ...s })),
      tasks: [
        {
          id: 'task_1',
          title: 'Complete binary tree traversal practice set',
          subjectId: 'sub_cs',
          dueDate: today,
          priority: 'high',
          completed: false,
          completedAt: null,
          createdAt: isoAgo(18)
        },
        {
          id: 'task_2',
          title: 'Review eigenvalues and diagonalization notes',
          subjectId: 'sub_math',
          dueDate: today,
          priority: 'high',
          completed: true,
          completedAt: isoAgo(2),
          createdAt: isoAgo(28)
        },
        {
          id: 'task_3',
          title: 'Solve 5 electromagnetism wave problems',
          subjectId: 'sub_phys',
          dueDate: addDaysISO(today, 1),
          priority: 'medium',
          completed: false,
          completedAt: null,
          createdAt: isoAgo(12)
        },
        {
          id: 'task_4',
          title: 'Draft thesis outline for modernism essay',
          subjectId: 'sub_lit',
          dueDate: addDaysISO(today, 2),
          priority: 'medium',
          completed: false,
          completedAt: null,
          createdAt: isoAgo(30)
        },
        {
          id: 'task_5',
          title: 'Build accessible color contrast token matrix',
          subjectId: 'sub_design',
          dueDate: today,
          priority: 'low',
          completed: true,
          completedAt: isoAgo(5),
          createdAt: isoAgo(36)
        },
        {
          id: 'task_6',
          title: 'Prepare lab report graphs and error analysis',
          subjectId: 'sub_phys',
          dueDate: addDaysISO(today, 3),
          priority: 'high',
          completed: false,
          completedAt: null,
          createdAt: isoAgo(8)
        },
        {
          id: 'task_7',
          title: 'Revise graph shortest-path algorithms (Dijkstra)',
          subjectId: 'sub_cs',
          dueDate: addDaysISO(today, -1),
          priority: 'medium',
          completed: true,
          completedAt: daysAgoISO(1, 17),
          createdAt: daysAgoISO(3, 10)
        },
        {
          id: 'task_8',
          title: 'Finish integral calculus weekly quiz prep',
          subjectId: 'sub_math',
          dueDate: addDaysISO(today, 4),
          priority: 'low',
          completed: false,
          completedAt: null,
          createdAt: isoAgo(4)
        }
      ],
      notes: [
        {
          id: 'note_1',
          title: 'Big-O Time Complexity Cheat Sheet',
          body: 'O(1) — Constant: Hash map lookup, array index access.\nO(log n) — Logarithmic: Binary search, balanced BST operations.\nO(n) — Linear: Single loop traversal, sliding window.\nO(n log n) — Linearithmic: Merge sort, heap sort, quicksort avg.\nO(n²) — Quadratic: Nested loops, bubble/insertion sort.\n\nQuick rule: Always check worst-case vs amortized complexity before optimizing.',
          subjectId: 'sub_cs',
          pinned: true,
          createdAt: daysAgoISO(2, 11),
          updatedAt: isoAgo(3)
        },
        {
          id: 'note_2',
          title: 'Linear Algebra — Key Identities',
          body: '1. Determinant of a product: det(AB) = det(A) · det(B)\n2. Eigenvalue relation: A·v = λ·v where det(A - λI) = 0\n3. Trace(A) equals the sum of eigenvalues; det(A) equals their product.\n4. Symmetric real matrices always have real eigenvalues and orthogonal eigenvectors.',
          subjectId: 'sub_math',
          pinned: true,
          createdAt: daysAgoISO(4, 15),
          updatedAt: isoAgo(16)
        },
        {
          id: 'note_3',
          title: 'Maxwell Equations Summary',
          body: 'Gauss (Electric): flux through closed surface equals enclosed charge / ε₀.\nGauss (Magnetic): zero net magnetic flux — no magnetic monopoles.\nFaraday: changing magnetic flux induces an electromotive force (EMF).\nAmpère-Maxwell: electric current + displacement current generate magnetic field.',
          subjectId: 'sub_phys',
          pinned: false,
          createdAt: daysAgoISO(1, 9),
          updatedAt: daysAgoISO(1, 9)
        }
      ],
      sessions: [
        { id: 'ses_1', durationMinutes: 25, subjectId: 'sub_cs', taskId: 'task_1', mode: 'focus', completedAt: isoAgo(1) },
        { id: 'ses_2', durationMinutes: 25, subjectId: 'sub_math', taskId: 'task_2', mode: 'focus', completedAt: isoAgo(3) },
        { id: 'ses_3', durationMinutes: 25, subjectId: 'sub_cs', taskId: 'task_7', mode: 'focus', completedAt: daysAgoISO(1, 16) },
        { id: 'ses_4', durationMinutes: 50, subjectId: 'sub_phys', taskId: 'task_3', mode: 'focus', completedAt: daysAgoISO(1, 11) },
        { id: 'ses_5', durationMinutes: 25, subjectId: 'sub_lit', taskId: 'task_4', mode: 'focus', completedAt: daysAgoISO(2, 18) },
        { id: 'ses_6', durationMinutes: 25, subjectId: 'sub_design', taskId: 'task_5', mode: 'focus', completedAt: daysAgoISO(2, 14) },
        { id: 'ses_7', durationMinutes: 50, subjectId: 'sub_math', taskId: 'task_8', mode: 'focus', completedAt: daysAgoISO(3, 15) },
        { id: 'ses_8', durationMinutes: 25, subjectId: 'sub_cs', taskId: null, mode: 'focus', completedAt: daysAgoISO(4, 19) },
        { id: 'ses_9', durationMinutes: 25, subjectId: 'sub_phys', taskId: null, mode: 'focus', completedAt: daysAgoISO(5, 13) }
      ]
    };
  }

  /** Copy raw text to a recovery key. Returns false if it could not be stored. */
  function backupRaw(raw) {
    try {
      const store = global.localStorage;
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key.startsWith(RECOVERY_PREFIX) && store.getItem(key) === raw) return true;
      }
      const base = `${RECOVERY_PREFIX}${Date.now()}`;
      let key = base;
      for (let n = 1; store.getItem(key) !== null; n += 1) {
        key = `${base}_${n}`;
      }
      store.setItem(key, raw);
      return true;
    } catch (_) {
      return false;
    }
  }

  function seedV2() {
    const seed = createSeedState();
    return normalize(seed, seed).state;
  }

  function parse(raw) {
    try {
      const value = JSON.parse(raw);
      return isObject(value) ? value : null;
    } catch (_) {
      return null;
    }
  }

  /** Normalise parsed data, backing up the original first if anything would be lost. */
  function adopt(parsed, raw) {
    const { state, issues } = normalize(parsed, createSeedState());
    if (issues.length) {
      notice = 'repaired';
      if (!backupRaw(raw)) writeBlocked = true;
    }
    return state;
  }

  function loadState() {
    writeBlocked = false;
    notice = null;
    let current;
    let legacy;
    try {
      current = global.localStorage.getItem(STORAGE_KEY);
      legacy = global.localStorage.getItem(LEGACY_KEY);
    } catch (_) {
      writeBlocked = true;
      notice = 'unavailable';
      return seedV2();
    }

    if (current !== null) {
      const parsed = parse(current);
      if (parsed) {
        if (Number(parsed.version) > VERSION) {
          writeBlocked = true;
          notice = 'newer';
          return normalize(parsed, createSeedState()).state;
        }
        return adopt(parsed, current);
      }
      if (!backupRaw(current)) writeBlocked = true;
      const older = legacy !== null ? parse(legacy) : null;
      const state = older ? adopt(older, legacy) : seedV2();
      notice = 'recovered';
      return state;
    }

    if (legacy !== null) {
      const parsed = parse(legacy);
      let state;
      if (parsed) {
        state = adopt(parsed, legacy);
      } else {
        if (!backupRaw(legacy)) writeBlocked = true;
        notice = 'recovered';
        state = seedV2();
      }
      saveState(state);
      return state;
    }

    const seeded = seedV2();
    saveState(seeded);
    return seeded;
  }

  function saveState(state) {
    if (writeBlocked) return false;
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (_) {
      return false;
    }
  }

  /**
   * Replace all stored data (import, demo reset). The old copy is backed up
   * first; if that fails, nothing changes and false is returned.
   */
  function replaceState(next) {
    if (writeBlocked) return false;
    try {
      const current = global.localStorage.getItem(STORAGE_KEY);
      if (current !== null && !backupRaw(current)) return false;
    } catch (_) {
      return false;
    }
    return saveState(next);
  }

  function resetState() {
    const seeded = seedV2();
    return replaceState(seeded) ? seeded : null;
  }

  function importJSON(text) {
    const result = parseBackup(text, createSeedState());
    // A timer saved inside an old backup must not resume or log itself.
    if (result.ok) result.state.activeFocus = null;
    return result;
  }

  function getRecoveryEntries() {
    const entries = [];
    try {
      const store = global.localStorage;
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key.startsWith(RECOVERY_PREFIX)) entries.push({ key, raw: store.getItem(key) });
      }
    } catch (_) {
      return [];
    }
    return entries.sort((a, b) => a.key.localeCompare(b.key));
  }

  function getSubject(state, subjectId) {
    return (
      state.subjects.find((s) => s.id === subjectId) ||
      { id: 'general', name: 'General', color: '#c4b5fd' }
    );
  }

  function getFocusMinutesOnDate(state, dateISO) {
    return state.sessions
      .filter((s) => s.mode === 'focus' && s.completedAt && localDateOf(s.completedAt) === dateISO)
      .reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0);
  }

  function getCompletedTasksOnDate(state, dateISO) {
    return state.tasks.filter(
      (t) => t.completed && t.completedAt && localDateOf(t.completedAt) === dateISO
    ).length;
  }

  function computeStreak(state) {
    const activeDates = new Set();
    state.sessions.forEach((s) => {
      if (s.mode === 'focus' && s.completedAt) activeDates.add(localDateOf(s.completedAt));
    });
    state.tasks.forEach((t) => {
      if (t.completed && t.completedAt) activeDates.add(localDateOf(t.completedAt));
    });

    const today = todayISO();
    let cursor = activeDates.has(today) ? today : addDaysISO(today, -1);
    let streak = 0;
    while (activeDates.has(cursor)) {
      streak += 1;
      cursor = addDaysISO(cursor, -1);
    }
    return streak;
  }

  function getWeeklyActivity(state) {
    const today = todayISO();
    const days = [];
    for (let i = 6; i >= 0; i -= 1) {
      const iso = addDaysISO(today, -i);
      const d = FF.utils.parseISO(iso);
      days.push({
        iso,
        label: d.toLocaleDateString(undefined, { weekday: 'short' }),
        shortDate: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        minutes: getFocusMinutesOnDate(state, iso),
        tasks: getCompletedTasksOnDate(state, iso),
        isToday: iso === today
      });
    }
    return days;
  }

  function getSubjectBreakdown(state) {
    const totals = new Map();
    state.subjects.forEach((s) => totals.set(s.id, { subject: s, minutes: 0, tasksTotal: 0, tasksDone: 0 }));

    state.sessions.forEach((ses) => {
      if (ses.mode !== 'focus') return;
      const entry = totals.get(ses.subjectId);
      if (entry) entry.minutes += Number(ses.durationMinutes) || 0;
    });

    state.tasks.forEach((t) => {
      const entry = totals.get(t.subjectId);
      if (!entry) return;
      entry.tasksTotal += 1;
      if (t.completed) entry.tasksDone += 1;
    });

    return Array.from(totals.values()).sort((a, b) => b.minutes - a.minutes || b.tasksTotal - a.tasksTotal);
  }

  function download(filename, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function exportStateJSON(state) {
    download(`focusflow-backup-${todayISO()}.json`, JSON.stringify(state, null, 2));
  }

  function exportRecovery() {
    download(`focusflow-recovery-${todayISO()}.json`, JSON.stringify(getRecoveryEntries(), null, 2));
  }

  FF.storage = {
    STORAGE_KEY,
    LEGACY_KEY,
    getNotice: () => notice,
    isReadOnly: () => writeBlocked,
    replaceState,
    importJSON,
    getRecoveryEntries,
    exportRecovery,
    DEFAULT_SUBJECTS,
    loadState,
    saveState,
    resetState,
    createSeedState,
    getSubject,
    getFocusMinutesOnDate,
    getCompletedTasksOnDate,
    computeStreak,
    getWeeklyActivity,
    getSubjectBreakdown,
    exportStateJSON,
    createId: uid
  };
})(window);
