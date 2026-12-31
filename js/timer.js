/**
 * FocusFlow Pomodoro Timer Engine
 * Manages countdown accuracy, presets, pause/resume/reset, and session logging callbacks.
 */
(function (global) {
  'use strict';

  const FF = (global.FocusFlow = global.FocusFlow || {});

  const PRESETS = {
    focus: { id: 'focus', label: 'Focus Session', minutes: 25 },
    short: { id: 'short', label: 'Short Break', minutes: 5 },
    long: { id: 'long', label: 'Long Break', minutes: 15 }
  };

  function createTimerController(callbacks) {
    const cbs = callbacks || {};
    let mode = 'focus';
    let totalSeconds = PRESETS.focus.minutes * 60;
    let remainingSeconds = totalSeconds;
    let isRunning = false;
    let intervalId = null;
    let endTimestamp = null;
    let subjectId = null;
    let taskId = null;
    // A session is "active" from Start until it completes or is reset.
    let active = false;
    let focusId = null;

    function notify() {
      if (typeof cbs.onTick === 'function') {
        cbs.onTick(getSnapshot());
      }
    }

    function getSnapshot() {
      const progress = totalSeconds > 0 ? 1 - remainingSeconds / totalSeconds : 0;
      return {
        mode,
        label: PRESETS[mode]?.label || 'Custom Focus',
        totalSeconds,
        remainingSeconds,
        isRunning,
        active,
        progress,
        subjectId,
        taskId,
        durationMinutes: Math.max(1, Math.round(totalSeconds / 60))
      };
    }

    /** Plain data needed to bring an active session back after a reload. */
    function serialize() {
      if (!active) return null;
      return {
        id: focusId,
        taskId,
        subjectId,
        mode,
        totalSeconds,
        endsAt: isRunning ? endTimestamp : null,
        pausedRemaining: isRunning ? null : remainingSeconds
      };
    }

    function save() {
      if (typeof cbs.onPersist === 'function') cbs.onPersist(serialize());
    }

    function deactivate() {
      active = false;
      focusId = null;
    }

    function clearLoop() {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    }

    function complete() {
      const finished = { id: focusId, completedAt: new Date(Math.min(endTimestamp || Date.now(), Date.now())).toISOString() };
      clearLoop();
      isRunning = false;
      remainingSeconds = 0;
      endTimestamp = null;
      deactivate();
      notify();

      if (typeof cbs.onComplete === 'function') {
        cbs.onComplete({ ...getSnapshot(), ...finished });
      }

      // Auto-ready back to full duration for next run
      remainingSeconds = totalSeconds;
      notify();
    }

    function runLoop() {
      intervalId = setInterval(() => {
        const diffMs = endTimestamp - Date.now();
        const nextRemaining = Math.min(totalSeconds, Math.max(0, Math.ceil(diffMs / 1000)));
        if (nextRemaining !== remainingSeconds) {
          remainingSeconds = nextRemaining;
          notify();
        }
        if (diffMs <= 0) {
          complete();
        }
      }, 250);
    }

    function start() {
      if (isRunning) return;
      if (remainingSeconds <= 0) {
        remainingSeconds = totalSeconds;
      }
      if (!active) {
        active = true;
        focusId = `focus_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      }
      isRunning = true;
      endTimestamp = Date.now() + remainingSeconds * 1000;
      notify();
      runLoop();
      save();
    }

    /** Apply saved session data (or null for "no session"). */
    function restore(data) {
      clearLoop();
      endTimestamp = null;
      isRunning = false;
      if (!data) {
        deactivate();
        remainingSeconds = totalSeconds;
        notify();
        return;
      }
      active = true;
      focusId = data.id;
      mode = data.mode;
      totalSeconds = data.totalSeconds;
      subjectId = data.subjectId || null;
      taskId = data.taskId || null;
      if (data.endsAt) {
        endTimestamp = data.endsAt;
        remainingSeconds = Math.min(totalSeconds, Math.max(0, Math.ceil((data.endsAt - Date.now()) / 1000)));
        isRunning = true;
        if (remainingSeconds === 0) {
          complete();
          return;
        }
        runLoop();
      } else {
        remainingSeconds = Math.min(totalSeconds, data.pausedRemaining);
      }
      notify();
    }

    function pause() {
      if (!isRunning) return;
      clearLoop();
      const diffMs = endTimestamp - Date.now();
      if (diffMs <= 0) {
        // Countdown already expired (e.g. between ticks or on wake); complete instead of pausing at 1s.
        complete();
        return;
      }
      remainingSeconds = Math.min(totalSeconds, Math.max(1, Math.ceil(diffMs / 1000)));
      isRunning = false;
      endTimestamp = null;
      notify();
      save();
    }

    function toggle() {
      if (isRunning) pause();
      else start();
    }

    function reset() {
      clearLoop();
      isRunning = false;
      endTimestamp = null;
      remainingSeconds = totalSeconds;
      deactivate();
      notify();
      save();
    }

    function setMode(nextMode, customMinutes) {
      clearLoop();
      isRunning = false;
      endTimestamp = null;
      mode = PRESETS[nextMode] ? nextMode : 'focus';
      const mins =
        typeof customMinutes === 'number' && customMinutes >= 1 && customMinutes <= 180
          ? Math.round(customMinutes)
          : PRESETS[mode].minutes;
      totalSeconds = mins * 60;
      remainingSeconds = totalSeconds;
      deactivate();
      notify();
      save();
    }

    function setContext(nextSubjectId, nextTaskId) {
      subjectId = nextSubjectId || null;
      taskId = nextTaskId || null;
      notify();
      if (active) save();
    }

    return {
      PRESETS,
      getSnapshot,
      start,
      pause,
      toggle,
      reset,
      setMode,
      setContext,
      serialize,
      restore
    };
  }

  FF.timer = {
    PRESETS,
    createTimerController
  };
})(window);
