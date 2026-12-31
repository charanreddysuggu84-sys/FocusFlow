/**
 * FocusFlow Application Orchestrator
 * Connects state storage, navigation routing, focus timer, modals, events & shortcuts.
 */
(function (global) {
  'use strict';

  const FF = global.FocusFlow;
  const {
    icon,
    hydrateIcons,
    escapeHtml,
    todayISO,
    addDaysISO,
    startOfWeekISO,
    formatLongDate,
    formatClock,
    getInitials,
    countWords,
    showToast,
    playChime
  } = FF.utils;

  const {
    loadState,
    saveState,
    resetState,
    getFocusMinutesOnDate,
    exportStateJSON,
    createId
  } = FF.storage;

  const VIEW_TITLES = {
    dashboard: 'Dashboard',
    tasks: 'Task Manager',
    planner: 'Study Planner',
    timer: 'Focus Timer',
    progress: 'Progress Tracker',
    notes: 'Study Notes'
  };

  let state = loadState();
  const baseTitle = 'FocusFlow — Plan Smart. Study Better.';

  const ui = {
    view: 'dashboard',
    soloFocus: false,
    taskFilters: {
      status: 'all',
      subjectId: 'all',
      priority: 'all',
      sort: 'due',
      search: ''
    },
    planner: {
      mode: 'week',
      weekStart: startOfWeekISO(todayISO()),
      blockDate: null
    },
    notes: {
      selectedId: state.notes[0]?.id || null,
      search: '',
      subjectFilter: 'all',
      drafts: {}
    }
  };

  let lastFocusedElement = null;
  let currentDay = todayISO();

  const dom = {
    root: document.documentElement,
    viewRoot: document.getElementById('view-root'),
    topbarTitle: document.getElementById('topbar-title'),
    topbarDate: document.getElementById('topbar-date'),
    topbarTimerPill: document.getElementById('topbar-timer-pill'),
    topbarTimerText: document.getElementById('topbar-timer-text'),
    sidebarTimerDot: document.getElementById('sidebar-timer-dot'),
    sidebar: document.getElementById('sidebar'),
    sidebarOverlay: document.getElementById('sidebar-overlay'),
    mobileMenuBtn: document.getElementById('mobile-menu-btn'),
    badgePending: document.getElementById('badge-pending-tasks'),
    badgeNotes: document.getElementById('badge-notes-count'),
    goalValue: document.getElementById('sidebar-goal-value'),
    goalFill: document.getElementById('sidebar-goal-fill'),
    goalTrack: document.getElementById('sidebar-goal-track'),
    goalMeta: document.getElementById('sidebar-goal-meta'),
    profileInitials: document.getElementById('profile-initials'),
    themeToggle: document.getElementById('theme-toggle'),
    topbarThemeIcon: document.getElementById('topbar-theme-icon'),
    sidebarThemeIcon: document.getElementById('sidebar-theme-icon'),
    sidebarThemeLabel: document.getElementById('sidebar-theme-label'),
    modalBackdrop: document.getElementById('modal-backdrop'),
    modalTitle: document.getElementById('modal-title'),
    modalBody: document.getElementById('modal-body'),
    modalCloseBtn: document.getElementById('modal-close-btn')
  };

  /* ---------------- Timer Controller ---------------- */
  const timer = FF.timer.createTimerController({
    onPersist(activeFocus) {
      state.activeFocus = activeFocus;
      persist();
    },
    onTick(snapshot) {
      updateTimerLiveUI(snapshot);
    },
    onComplete(snapshot) {
      if (state.settings.soundEnabled) {
        playChime();
      }
      // Another tab may already have logged this session.
      const stored = FF.storage.isReadOnly() ? null : loadState();
      if (stored && stored.sessions.some((s) => s.id === `ses_${snapshot.id}`)) {
        state = stored;
        updateChrome();
        renderCurrentView();
        return;
      }
      if (snapshot.mode === 'focus') {
        FF.actions.logSession(state, snapshot, state.subjects[0]?.id || '');
        persist();
        showToast(`Awesome! ${snapshot.durationMinutes}-minute focus session logged.`, {
          type: 'success',
          duration: 5000
        });
      } else {
        state.activeFocus = null;
        persist();
        showToast(`${snapshot.label} finished — ready for your next deep focus block!`, {
          type: 'info',
          duration: 5000
        });
      }
      if (FF.scene3d && typeof FF.scene3d.triggerCompletionBurst === 'function') {
        FF.scene3d.triggerCompletionBurst();
      }
      const burstEl = document.getElementById('timer-burst-overlay');
      if (burstEl) {
        burstEl.classList.remove('is-bursting');
        void burstEl.offsetWidth;
        burstEl.classList.add('is-bursting');
      }
      updateChrome();
      if (ui.view === 'dashboard' || ui.view === 'progress') {
        renderCurrentView();
      } else if (ui.view === 'timer') {
        setTimeout(() => renderCurrentView({ skipAnim: true }), 820);
      }
    }
  });

  // Initialize default subject context on timer
  if (state.subjects[0]) {
    timer.setContext(state.subjects[0].id, null);
  }

  let saveWarningShown = false;

  /** Returns how many tasks moved, saving only if something did. */
  function runRollover() {
    currentDay = todayISO();
    const moved = FF.rollover.apply(state, currentDay);
    if (moved.length && !FF.storage.isReadOnly()) persist();
    return moved.length;
  }

  function persist() {
    if (saveState(state)) {
      saveWarningShown = false;
      return;
    }
    if (saveWarningShown) return;
    saveWarningShown = true;
    showToast('Changes are NOT being saved. Export a backup from Preferences.', {
      type: 'warning',
      duration: 8000
    });
  }

  const NOTICES = {
    recovered: 'Saved data was unreadable. A copy was kept: see Preferences > recovery data.',
    repaired: 'Some saved entries were invalid. The original was kept: see Preferences > recovery data.',
    newer: 'This data comes from a newer FocusFlow. Opened read-only; changes will not be saved.',
    unavailable: 'Browser storage is blocked. Changes will not be saved.'
  };

  function showStorageNotice() {
    const message = NOTICES[FF.storage.getNotice()];
    if (message) showToast(message, { type: 'warning', duration: 9000 });
  }

  function adoptState(next) {
    state = next;
    ui.notes.selectedId = state.notes[0]?.id || null;
    ui.notes.drafts = {};
    applyTheme(state.theme);
    closeModal();
    runRollover();
    timer.restore(state.activeFocus);
    updateChrome();
    renderCurrentView();
  }

  async function importBackup(file) {
    let text;
    try {
      text = await file.text();
    } catch (_) {
      showToast('Could not read that file.', { type: 'warning' });
      return;
    }
    const result = FF.storage.importJSON(text);
    if (!result.ok) {
      showToast(result.errors[0], { type: 'warning', duration: 6000 });
      return;
    }
    const skipped = result.issues.length ? `\n${result.issues.length} invalid value(s) will be skipped or reset.` : '';
    const summary = `Replace your data with ${result.state.tasks.length} tasks and ${result.state.notes.length} notes?${skipped}\nA recovery copy of the current data is kept.`;
    if (!global.confirm(summary)) return;
    if (!FF.storage.replaceState(result.state)) {
      showToast('Import cancelled: could not save safely.', { type: 'warning' });
      return;
    }
    adoptState(result.state);
    showToast('Backup imported', { type: 'success' });
  }

  // Another tab saved: reload so this tab does not overwrite it with old data.
  global.addEventListener('storage', (e) => {
    if (e.key !== FF.storage.STORAGE_KEY || e.newValue === null) return;
    state = loadState();
    applyTheme(state.theme);
    timer.restore(state.activeFocus);
    updateChrome();
    renderCurrentView({ skipAnim: true });
  });

  /* ---------------- Theme Management ---------------- */
  function applyTheme(theme) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    dom.root.setAttribute('data-theme', state.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', state.theme === 'light' ? '#eef2ff' : '#080d1e');
    }

    const isLight = state.theme === 'light';
    const nextIcon = isLight ? icon('moon') : icon('sun');
    if (dom.topbarThemeIcon) dom.topbarThemeIcon.innerHTML = nextIcon;
    if (dom.sidebarThemeIcon) dom.sidebarThemeIcon.innerHTML = nextIcon;
    if (dom.sidebarThemeLabel) dom.sidebarThemeLabel.textContent = isLight ? 'Dark Mode' : 'Light Mode';
    if (dom.themeToggle) {
      dom.themeToggle.setAttribute('aria-label', isLight ? 'Switch to dark mode' : 'Switch to light mode');
    }
    if (FF.scene3d && typeof FF.scene3d.setTheme === 'function') {
      FF.scene3d.setTheme(state.theme);
    }
  }

  function toggleTheme() {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    persist();
    showToast(`Switched to ${state.theme === 'dark' ? 'Dark' : 'Light'} mode`, { type: 'info', duration: 1800 });
  }

  /* ---------------- Live Chrome & Timer Sync ---------------- */
  function updateChrome() {
    const pending = state.tasks.filter((t) => !t.completed).length;
    const focusToday = getFocusMinutesOnDate(state, todayISO());
    const goal = state.profile.dailyGoalMinutes || 120;
    const pct = Math.min(100, Math.round((focusToday / goal) * 100));

    dom.badgePending.textContent = String(pending);
    dom.badgeNotes.textContent = String(state.notes.length);
    dom.goalValue.textContent = `${focusToday} / ${goal}m`;
    dom.goalFill.style.width = `${pct}%`;
    dom.goalTrack.setAttribute('aria-valuenow', String(pct));
    dom.goalMeta.textContent =
      pct >= 100
        ? 'Daily focus goal crushed! Fantastic work.'
        : `${Math.max(0, goal - focusToday)} min remaining to hit today's goal.`;
    dom.profileInitials.textContent = getInitials(state.profile.name);
    dom.topbarDate.textContent = formatLongDate(new Date());
    dom.topbarTitle.textContent = VIEW_TITLES[ui.view] || 'FocusFlow';

    document.querySelectorAll('[data-nav]').forEach((btn) => {
      const target = btn.getAttribute('data-nav');
      const isNav = btn.classList.contains('nav-item') || btn.classList.contains('bottom-nav-item');
      if (!isNav) return;
      const active = target === ui.view;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    positionNavPill();
  }

  function positionNavPill() {
    const pill = document.getElementById('nav-active-pill');
    const activeBtn = document.querySelector('.sidebar-nav .nav-item.is-active');
    if (!pill || !activeBtn) return;
    pill.style.opacity = '1';
    pill.style.height = `${activeBtn.offsetHeight}px`;
    pill.style.transform = `translateY(${activeBtn.offsetTop}px)`;
  }

  function startLiveClock() {
    const clockEl = document.getElementById('live-clock');
    const tick = () => {
      const now = new Date();
      if (todayISO() !== currentDay) {
        // The app stayed open past midnight.
        runRollover();
        updateChrome();
        const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
        if (!typing) renderCurrentView({ skipAnim: true });
      }
      const timeStr = now.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
      if (clockEl) clockEl.textContent = timeStr;

      // Sync Futuristic 3D Spatial Clock widget on Dashboard
      const holoDigital = document.getElementById('holo-clock-digital');
      if (holoDigital) holoDigital.textContent = timeStr;

      const sec = now.getSeconds();
      const min = now.getMinutes() + sec / 60;
      const hr = (now.getHours() % 12) + min / 60;

      const hHand = document.getElementById('holo-hand-hour');
      const mHand = document.getElementById('holo-hand-min');
      const sHand = document.getElementById('holo-hand-sec');
      if (hHand) hHand.setAttribute('transform', `rotate(${(hr * 30).toFixed(1)} 50 50)`);
      if (mHand) mHand.setAttribute('transform', `rotate(${(min * 6).toFixed(1)} 50 50)`);
      if (sHand) sHand.setAttribute('transform', `rotate(${(sec * 6).toFixed(1)} 50 50)`);
    };
    tick();
    setInterval(tick, 1000);
  }

  function updateNovaTip() {
    const tipEl = document.getElementById('nova-tip');
    const statusEl = document.getElementById('nova-status');
    if (!tipEl || !statusEl) return;

    const pending = state.tasks.filter((t) => !t.completed).length;
    const focusToday = getFocusMinutesOnDate(state, todayISO());
    const goal = state.profile.dailyGoalMinutes || 120;
    const remainingGoal = Math.max(0, goal - focusToday);

    if (timer.getSnapshot().isRunning) {
      statusEl.textContent = 'Focus Mode Active';
      tipEl.textContent = 'Deep focus aura is engaged. Keep going — distractions fade out when you commit to one task at a time.';
    } else if (remainingGoal === 0) {
      statusEl.textContent = 'Daily Goal Crushed';
      tipEl.textContent = `Amazing job, ${state.profile.name}! You hit ${focusToday} minutes today. Review your notes or plan tomorrow gently.`;
    } else if (pending > 0) {
      statusEl.textContent = `${pending} task${pending === 1 ? '' : 's'} active`;
      tipEl.textContent = `You're ${remainingGoal} min away from today's study goal. Click Start Focus or tap a planet in your Study Universe!`;
    } else {
      statusEl.textContent = 'All caught up';
      tipEl.textContent = 'Every task is complete! Capture key formulas in Study Notes or schedule your next week in Study Planner.';
    }
  }

  function initSpatialControls() {
    // Mouse-following volumetric spotlight aura
    const spotlight = document.getElementById('cursor-spotlight');
    if (spotlight && !reducedMotion()) {
      global.addEventListener(
        'pointermove',
        (e) => {
          if (e.pointerType !== 'mouse') return;
          spotlight.style.setProperty('--spot-x', `${e.clientX}px`);
          spotlight.style.setProperty('--spot-y', `${e.clientY}px`);
        },
        { passive: true }
      );
    }

    // Nova floating 3D holographic companion dock
    const fab = document.getElementById('nova-fab');
    const pop = document.getElementById('nova-popover');
    const closeBtn = document.getElementById('nova-close-btn');
    const focusBtn = document.getElementById('nova-focus-btn');
    const taskBtn = document.getElementById('nova-task-btn');
    const notesBtn = document.getElementById('nova-notes-btn');

    const toggleNova = (forceOpen) => {
      if (!pop || !fab) return;
      const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : pop.hidden;
      pop.hidden = !shouldOpen;
      fab.setAttribute('aria-expanded', String(shouldOpen));
      if (shouldOpen) updateNovaTip();
    };

    if (fab) fab.addEventListener('click', () => toggleNova());
    if (closeBtn) closeBtn.addEventListener('click', () => toggleNova(false));
    if (focusBtn) {
      focusBtn.addEventListener('click', () => {
        toggleNova(false);
        navigate('timer');
        if (!timer.getSnapshot().isRunning) timer.start();
      });
    }
    if (taskBtn) {
      taskBtn.addEventListener('click', () => {
        toggleNova(false);
        openTaskModal();
      });
    }
    if (notesBtn) {
      notesBtn.addEventListener('click', () => {
        toggleNova(false);
        navigate('notes');
      });
    }
  }

  function updateTimerLiveUI(snapshot) {
    const formatted = formatClock(snapshot.remainingSeconds);

    // Topbar pill & tab title
    if (snapshot.isRunning) {
      dom.topbarTimerPill.hidden = false;
      dom.topbarTimerText.textContent = formatted;
      dom.sidebarTimerDot.hidden = false;
      document.title = `${formatted} · ${snapshot.label} — FocusFlow`;
    } else {
      dom.topbarTimerPill.hidden = true;
      dom.sidebarTimerDot.hidden = true;
      document.title = baseTitle;
    }

    // Mini focus card on Dashboard
    const miniClock = document.getElementById('mini-focus-clock');
    if (miniClock) miniClock.textContent = formatted;
    const miniToggle = document.getElementById('mini-timer-toggle');
    if (miniToggle) {
      miniToggle.innerHTML = `${snapshot.isRunning ? icon('pause') : icon('play')}<span>${snapshot.isRunning ? 'Pause' : 'Start'}</span>`;
    }

    // Full Timer view
    const clockEl = document.getElementById('timer-clock-display');
    const circleEl = document.getElementById('timer-progress-circle');
    const statusEl = document.getElementById('timer-status-text');
    const toggleBtn = document.getElementById('timer-toggle-btn');
    const stageEl = document.querySelector('.timer-stage');

    if (clockEl) clockEl.textContent = formatted;
    if (circleEl) {
      const r = 118;
      const c = 2 * Math.PI * r;
      circleEl.setAttribute('stroke-dashoffset', (c * (1 - snapshot.progress)).toFixed(2));
    }
    if (statusEl) {
      statusEl.textContent = snapshot.isRunning ? 'Deep focus active' : 'Press Start or Space';
    }
    // Subject and task are fixed while a session is active.
    ['timer-subject-select', 'timer-task-select'].forEach((selectId) => {
      const select = document.getElementById(selectId);
      if (select) select.disabled = snapshot.active;
    });
    if (toggleBtn) {
      toggleBtn.innerHTML = `${snapshot.isRunning ? icon('pause') : icon('play')}<span>${snapshot.isRunning ? 'Pause' : 'Start Focus'}</span>`;
      toggleBtn.setAttribute('aria-label', snapshot.isRunning ? 'Pause timer' : 'Start timer');
    }
    if (stageEl) {
      stageEl.classList.toggle('is-running', snapshot.isRunning);
    }
    document.body.classList.toggle('focus-mode-active', snapshot.isRunning);
    if (FF.scene3d && typeof FF.scene3d.setTimerRunning === 'function') {
      FF.scene3d.setTimerRunning(snapshot.isRunning);
    }
  }

  /* ---------------- Navigation & Rendering ---------------- */
  function setMobileSidebar(open) {
    dom.sidebar.classList.toggle('is-open', open);
    dom.sidebarOverlay.classList.toggle('is-open', open);
    dom.mobileMenuBtn.setAttribute('aria-expanded', String(open));
  }

  function navigate(viewName) {
    if (!VIEW_TITLES[viewName]) return;
    ui.view = viewName;
    if (viewName !== 'timer') ui.soloFocus = false;
    setMobileSidebar(false);
    updateChrome();
    renderCurrentView();
    if (global.location.hash !== `#${viewName}`) {
      history.replaceState(null, '', `#${viewName}`);
    }
    const main = document.getElementById('main-content');
    if (main) main.scrollTop = 0;
  }

  function renderCurrentView(options) {
    const skipAnim = Boolean(options && options.skipAnim);
    const ctx = {
      state,
      ui,
      timerSnapshot: timer.getSnapshot()
    };
    let html = '';
    switch (ui.view) {
      case 'tasks':
        html = FF.views.renderTasks(ctx);
        break;
      case 'planner':
        html = FF.views.renderPlanner(ctx);
        break;
      case 'timer':
        html = FF.views.renderTimer(ctx);
        break;
      case 'progress':
        html = FF.views.renderProgress(ctx);
        break;
      case 'notes':
        html = FF.views.renderNotes(ctx);
        break;
      default:
        html = FF.views.renderDashboard(ctx);
    }

    dom.viewRoot.innerHTML = html;
    // Focus mode needs a task; its exit button lives in the task banner.
    if (!state.tasks.some((t) => t.id === ctx.timerSnapshot.taskId)) ui.soloFocus = false;
    document.body.classList.toggle('solo-focus', ui.soloFocus && ui.view === 'timer');
    if (!skipAnim) {
      // Trigger smooth re-entry animation on navigation
      dom.viewRoot.style.animation = 'none';
      void dom.viewRoot.offsetWidth;
      dom.viewRoot.style.animation = '';
    }

    updateTimerLiveUI(ctx.timerSnapshot);
    bindViewSpecificInputs();
    enhanceInteractiveFX(skipAnim);

    if (FF.scene3d && typeof FF.scene3d.syncViewScenes === 'function') {
      const totalTasks = state.tasks.length;
      const doneTasks = state.tasks.filter((t) => t.completed).length;
      const focusToday = getFocusMinutesOnDate(state, todayISO());
      const goal = state.profile.dailyGoalMinutes || 120;
      const heroMeta = {
        pendingTasks: totalTasks - doneTasks,
        completionPct: totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0,
        focusToday,
        goalPct: Math.min(100, Math.round((focusToday / goal) * 100))
      };
      FF.scene3d.syncViewScenes(ui.view, ctx.timerSnapshot.isRunning, heroMeta, navigate);
    }
  }

  /* ---------------- 3D Tilt, Magnetic Buttons, CountUp & Scroll Reveal ---------------- */
  const reducedMotion = () =>
    Boolean(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function enhanceInteractiveFX(skipAnim) {
    // 1. Animated KPI count-up on view entry
    if (!skipAnim && !reducedMotion()) {
      dom.viewRoot.querySelectorAll('[data-countup]').forEach((el) => {
        const target = Number(el.getAttribute('data-countup')) || 0;
        if (target === 0) return;
        const duration = 560;
        const start = performance.now();
        const step = (now) => {
          const p = Math.min(1, (now - start) / duration);
          const eased = 1 - Math.pow(1 - p, 3);
          el.textContent = String(Math.round(target * eased));
          if (p < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    }

    // 2. Scroll-triggered reveal animation
    const revealItems = dom.viewRoot.querySelectorAll('.reveal-item');
    if (revealItems.length) {
      if (!global.IntersectionObserver || reducedMotion() || skipAnim) {
        revealItems.forEach((el) => el.classList.add('is-revealed'));
      } else {
        const observer = new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (entry.isIntersecting) {
                entry.target.classList.remove('is-pending-reveal');
                entry.target.classList.add('is-revealed');
                observer.unobserve(entry.target);
              }
            });
          },
          { threshold: 0.08, rootMargin: '0px 0px -20px 0px' }
        );
        revealItems.forEach((el, i) => {
          const rect = el.getBoundingClientRect();
          if (rect.top < (global.innerHeight || 900) - 10) {
            el.classList.add('is-revealed');
          } else {
            el.style.transitionDelay = `${Math.min(i * 55, 220)}ms`;
            el.classList.add('is-pending-reveal');
            observer.observe(el);
          }
        });
      }
    }

    if (reducedMotion()) return;

    // 3. Cursor-tracked 3D tilt + specular glare on cards
    dom.viewRoot.querySelectorAll('.tilt-card').forEach((card) => {
      if (card.dataset.tiltBound) return;
      card.dataset.tiltBound = '1';
      card.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / Math.max(1, r.width);
        const y = (e.clientY - r.top) / Math.max(1, r.height);
        const rotY = (x - 0.5) * 8;
        const rotX = (0.5 - y) * 8;
        card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
        card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
        card.style.transform = `perspective(700px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateY(-4px)`;
      });
      card.addEventListener('pointerleave', () => {
        card.style.transform = '';
      });
    });

    // 4. Magnetic hover effect on primary CTA buttons
    dom.viewRoot.querySelectorAll('.btn-magnetic').forEach((btn) => {
      if (btn.dataset.magBound) return;
      btn.dataset.magBound = '1';
      btn.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const r = btn.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) * 0.14;
        const dy = (e.clientY - (r.top + r.height / 2)) * 0.18;
        btn.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      });
      btn.addEventListener('pointerleave', () => {
        btn.style.transform = '';
      });
    });
  }

  /* ---------------- Modal Controller ---------------- */
  function openModal(title, htmlContent, onMount) {
    lastFocusedElement = document.activeElement;
    dom.modalTitle.textContent = title;
    dom.modalBody.innerHTML = htmlContent;
    dom.modalBackdrop.hidden = false;
    hydrateIcons(dom.modalBody);

    if (typeof onMount === 'function') {
      onMount(dom.modalBody);
    }

    const firstInput = dom.modalBody.querySelector('input, select, textarea, button');
    if (firstInput) firstInput.focus();
  }

  function closeModal() {
    dom.modalBackdrop.hidden = true;
    dom.modalBody.innerHTML = '';
    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
      lastFocusedElement.focus();
      lastFocusedElement = null;
    }
  }

  function newTask(fields) {
    return {
      id: createId('task'),
      plannedDate: fields.dueDate,
      completed: false,
      completedAt: null,
      createdAt: new Date().toISOString(),
      rolloverCount: 0,
      energy: 'medium',
      context: 'any',
      estimateMinutes: 25,
      ...fields
    };
  }

  function openTaskModal(options) {
    const opts = options || {};
    const editingTask = opts.taskId ? state.tasks.find((t) => t.id === opts.taskId) : null;
    const isEdit = Boolean(editingTask);

    const titleVal = editingTask ? editingTask.title : '';
    const subjectVal = editingTask ? editingTask.subjectId : opts.subjectId || state.subjects[0]?.id || '';
    const dateVal = editingTask ? editingTask.dueDate : opts.dueDate || todayISO();
    const plannedVal = editingTask ? editingTask.plannedDate : dateVal;
    const priorityVal = editingTask ? editingTask.priority : 'medium';

    const html = `
      <form id="modal-task-form" class="stack-form" autocomplete="off">
        <div class="field">
          <label for="modal-task-title" class="field-label">Task Title</label>
          <input id="modal-task-title" name="title" type="text" class="input" required maxlength="140" placeholder="e.g., Revise Chapter 4 calculus theorems" value="${escapeHtml(titleVal)}" />
        </div>
        <div class="modal-grid-2">
          <div class="field">
            <label for="modal-task-subject" class="field-label">Subject</label>
            <select id="modal-task-subject" name="subjectId" class="select">
              ${state.subjects.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === subjectVal ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="modal-task-priority" class="field-label">Priority</label>
            <select id="modal-task-priority" name="priority" class="select">
              <option value="high" ${priorityVal === 'high' ? 'selected' : ''}>High</option>
              <option value="medium" ${priorityVal === 'medium' ? 'selected' : ''}>Medium</option>
              <option value="low" ${priorityVal === 'low' ? 'selected' : ''}>Low</option>
            </select>
          </div>
        </div>
        <div class="modal-grid-2">
          <div class="field">
            <label for="modal-task-date" class="field-label">Due Date</label>
            <input id="modal-task-date" name="dueDate" type="date" class="input" required value="${escapeHtml(dateVal)}" />
          </div>
          <div class="field">
            <label for="modal-task-planned" class="field-label">Planned Day</label>
            <input id="modal-task-planned" name="plannedDate" type="date" class="input" value="${escapeHtml(plannedVal)}" />
          </div>
        </div>
        <div class="modal-grid-2">
          <div class="field">
            <label for="modal-task-energy" class="field-label">Energy Needed</label>
            <select id="modal-task-energy" name="energy" class="select">
              ${['low', 'medium', 'high'].map((v) => `<option value="${v}" ${v === (editingTask?.energy || 'medium') ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="modal-task-context" class="field-label">Where</label>
            <select id="modal-task-context" name="context" class="select">
              ${[['any', 'Anywhere'], ['desk', 'Desk'], ['library', 'Library'], ['commute', 'Commute']].map(([v, label]) => `<option value="${v}" ${v === (editingTask?.context || 'any') ? 'selected' : ''}>${label}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label for="modal-task-estimate" class="field-label">Estimate (minutes)</label>
          <input id="modal-task-estimate" name="estimateMinutes" type="number" class="input" min="5" max="480" step="1" required value="${Number(editingTask?.estimateMinutes) || 25}" />
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-glass" data-action="close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Task'}</button>
        </div>
      </form>
    `;

    openModal(isEdit ? 'Edit Task' : 'New Study Task', html, (body) => {
      const form = body.querySelector('#modal-task-form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const title = String(fd.get('title') || '').trim();
        if (!title) return;
        const subjectId = String(fd.get('subjectId') || state.subjects[0]?.id || '');
        const dueDate = String(fd.get('dueDate') || todayISO());
        const priority = String(fd.get('priority') || 'medium');
        const energy = String(fd.get('energy') || 'medium');
        const context = String(fd.get('context') || 'any');
        const estimateMinutes = Math.max(5, Math.min(480, Math.round(Number(fd.get('estimateMinutes')) || 25)));
        // An untouched planned day that matched the due date keeps following it.
        const typed = String(fd.get('plannedDate') || '');
        const plannedDate = !typed || (typed === plannedVal && plannedVal === dateVal) ? dueDate : typed;

        const target = isEdit ? state.tasks.find((t) => t.id === opts.taskId) : null;
        if (isEdit && !target) {
          showToast('That task no longer exists.', { type: 'warning' });
          closeModal();
          return;
        }
        if (target) {
          target.plannedDate = plannedDate;
          Object.assign(target, { energy, context, estimateMinutes });
          target.title = title;
          target.subjectId = subjectId;
          target.dueDate = dueDate;
          target.priority = priority;
          showToast('Task updated', { type: 'success' });
        } else {
          state.tasks.unshift(newTask({ title, subjectId, dueDate, plannedDate, priority, energy, context, estimateMinutes }));
          showToast('Task added to your plan', { type: 'success' });
        }

        persist();
        closeModal();
        updateChrome();
        renderCurrentView();
      });
    });
  }

  function openSettingsModal() {
    const html = `
      <form id="modal-settings-form" class="stack-form" autocomplete="off">
        <div class="modal-grid-2">
          <div class="field">
            <label for="pref-name" class="field-label">Your Name</label>
            <input id="pref-name" name="name" type="text" class="input" maxlength="40" required value="${escapeHtml(state.profile.name)}" />
          </div>
          <div class="field">
            <label for="pref-goal" class="field-label">Daily Focus Goal (min)</label>
            <input id="pref-goal" name="goal" type="number" class="input" min="15" max="600" step="5" required value="${state.profile.dailyGoalMinutes}" />
          </div>
        </div>
        <label class="check-row">
          <input id="pref-rollover" type="checkbox" ${state.settings.autoRollover ? 'checked' : ''} />
          Carry unfinished tasks forward to today
        </label>
        <div class="modal-actions">
          <button type="submit" class="btn btn-primary btn-sm">Save Preferences</button>
        </div>
      </form>

      <hr class="settings-divider" />
      <h3 class="settings-section-title">Manage Subjects</h3>
      <form id="add-subject-form" class="subject-add-row" autocomplete="off">
        <input id="new-subject-name" type="text" class="input" placeholder="Add subject (e.g., Biology)" maxlength="32" required />
        <input id="new-subject-color" type="color" class="subject-color-input" value="#22d3ee" aria-label="Choose subject color" />
        <button type="submit" class="btn btn-glass btn-sm">Add</button>
      </form>
      <div class="subject-chip-list" id="settings-subject-list">
        ${state.subjects
          .map(
            (s) => `
          <span class="subject-chip-edit">
            <span class="legend-dot" style="background:${escapeHtml(s.color)}"></span>
            ${escapeHtml(s.name)}
            ${
              state.subjects.length > 1
                ? `<button type="button" data-action="remove-subject" data-id="${escapeHtml(s.id)}" aria-label="Remove ${escapeHtml(s.name)}">&times;</button>`
                : ''
            }
          </span>
        `
          )
          .join('')}
      </div>

      <hr class="settings-divider" />
      <h3 class="settings-section-title">Data & Backup (localStorage)</h3>
      <div class="settings-utility-row">
        <button type="button" class="btn btn-glass btn-sm" data-action="export-data">${icon('download')} Export JSON Backup</button>
        <label class="btn btn-glass btn-sm">Import Backup
          <input type="file" id="import-file" accept="application/json,.json" class="sr-only" />
        </label>
        ${FF.storage.getRecoveryEntries().length
          ? '<button type="button" class="btn btn-glass btn-sm" data-action="export-recovery">Download recovery data</button>'
          : ''}
        <button type="button" class="btn btn-glass btn-sm btn-danger-soft" data-action="reset-demo-data">${icon('reset')} Restore Demo Data</button>
      </div>
    `;

    openModal('Workspace Preferences', html, (body) => {
      body.querySelector('#modal-settings-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = String(body.querySelector('#pref-name').value || '').trim();
        const goal = Math.max(15, Math.min(600, Number(body.querySelector('#pref-goal').value) || 120));
        if (name) state.profile.name = name;
        state.profile.dailyGoalMinutes = goal;
        state.settings.autoRollover = body.querySelector('#pref-rollover').checked;
        runRollover();
        persist();
        updateChrome();
        renderCurrentView();
        closeModal();
        showToast('Preferences saved', { type: 'success' });
      });

      body.querySelector('#import-file').addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) importBackup(file);
        e.target.value = '';
      });

      body.querySelector('#add-subject-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const nameInput = body.querySelector('#new-subject-name');
        const colorInput = body.querySelector('#new-subject-color');
        const name = nameInput.value.trim();
        if (!name) return;
        state.subjects.push({
          id: createId('sub'),
          name,
          color: colorInput.value || '#a78bfa'
        });
        persist();
        updateChrome();
        renderCurrentView();
        openSettingsModal(); // refresh chips
        showToast(`Added subject "${name}"`, { type: 'success' });
      });
    });
  }

  /* ---------------- Single-task focus ---------------- */
  /** Only one session at a time: ask before throwing away the current one. */
  function releaseActiveSession(nextTaskId) {
    const snap = timer.getSnapshot();
    if (!snap.active || (nextTaskId && snap.taskId === nextTaskId)) return true;
    const task = state.tasks.find((t) => t.id === snap.taskId);
    const label = task ? `"${task.title}"` : 'your current session';
    if (!global.confirm(`A session on ${label} is in progress. Discard it? It will not be logged.`)) return false;
    timer.reset();
    return true;
  }

  function focusOnTask(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task || !releaseActiveSession(task.id)) return;
    // A new task always starts from a focus block, not a leftover break.
    if (!timer.getSnapshot().active) {
      if (timer.getSnapshot().mode !== 'focus') timer.setMode('focus');
      timer.setContext(task.subjectId, task.id);
    }
    ui.soloFocus = true;
    navigate('timer');
  }

  /* ---------------- CRUD Helpers ---------------- */
  function toggleTaskComplete(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    task.completed = !task.completed;
    task.completedAt = task.completed ? new Date().toISOString() : null;
    persist();
    updateChrome();
    renderCurrentView();
    showToast(task.completed ? 'Task completed!' : 'Task moved back to active', {
      type: task.completed ? 'success' : 'info',
      duration: 2000
    });
  }

  function deleteTaskWithUndo(taskId) {
    const result = FF.actions.removeWhere(state, 'tasks', (t) => t.id === taskId);
    if (!result.count) return;
    if (timer.getSnapshot().taskId === taskId) {
      timer.setContext(timer.getSnapshot().subjectId, null);
    }
    refresh();
    offerUndo(`Deleted "${result.items[0].title}"`, result, 'Task restored');
  }

  function deleteNoteWithUndo(noteId) {
    const result = FF.actions.removeWhere(state, 'notes', (n) => n.id === noteId);
    if (!result.count) return;
    delete ui.notes.drafts[noteId];
    if (ui.notes.selectedId === noteId) ui.notes.selectedId = state.notes[0]?.id || null;
    refresh();
    offerUndo(`Deleted note "${result.items[0].title || 'Untitled'}"`, result, 'Note restored', () => {
      ui.notes.selectedId = noteId;
    });
  }

  function refresh() {
    persist();
    updateChrome();
    renderCurrentView();
  }

  function offerUndo(message, result, restoredMessage, afterUndo) {
    showToast(message, {
      type: 'warning',
      actionLabel: 'Undo',
      onAction() {
        result.undo(state);
        if (afterUndo) afterUndo();
        refresh();
        showToast(restoredMessage, { type: 'success', duration: 2000 });
      }
    });
  }

  /* ---------------- View-Specific Input Listeners ---------------- */
  function bindViewSpecificInputs() {
    // Inline quick-add task form
    const inlineTaskForm = document.getElementById('inline-task-form');
    if (inlineTaskForm) {
      inlineTaskForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(inlineTaskForm);
        const title = String(fd.get('title') || '').trim();
        if (!title) return;
        state.tasks.unshift(newTask({
          title,
          subjectId: String(fd.get('subjectId') || state.subjects[0]?.id || ''),
          dueDate: String(fd.get('dueDate') || todayISO()),
          priority: String(fd.get('priority') || 'medium')
        }));
        persist();
        updateChrome();
        renderCurrentView();
        showToast('Task added', { type: 'success', duration: 2000 });
        const input = document.getElementById('inline-task-title');
        if (input) input.focus();
      });
    }

    const blockForm = document.getElementById('block-form');
    if (blockForm) {
      blockForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(blockForm);
        const block = {
          id: createId('block'),
          date: ui.planner.blockDate || todayISO(),
          start: String(fd.get('start') || ''),
          end: String(fd.get('end') || ''),
          energy: String(fd.get('energy') || 'medium'),
          context: String(fd.get('context') || 'any'),
          taskId: null
        };
        const [problem] = FF.scheduler.validateBlock(state, block);
        if (problem) {
          document.getElementById('block-error').textContent = problem;
          return;
        }
        state.timeBlocks.push(block);
        refresh();
      });
    }

    // Task filters
    const taskSearch = document.getElementById('task-search-input');
    if (taskSearch) {
      taskSearch.addEventListener('input', (e) => {
        ui.taskFilters.search = e.target.value;
        const pos = e.target.selectionStart;
        renderCurrentView({ skipAnim: true });
        const next = document.getElementById('task-search-input');
        if (next) {
          next.focus();
          next.setSelectionRange(pos, pos);
        }
      });
    }
    const subFilter = document.getElementById('task-subject-filter');
    if (subFilter) {
      subFilter.addEventListener('change', (e) => {
        ui.taskFilters.subjectId = e.target.value;
        renderCurrentView();
      });
    }
    const priFilter = document.getElementById('task-priority-filter');
    if (priFilter) {
      priFilter.addEventListener('change', (e) => {
        ui.taskFilters.priority = e.target.value;
        renderCurrentView();
      });
    }
    const sortSel = document.getElementById('task-sort-select');
    if (sortSel) {
      sortSel.addEventListener('change', (e) => {
        ui.taskFilters.sort = e.target.value;
        renderCurrentView();
      });
    }

    // Timer context selects
    const timerSubSel = document.getElementById('timer-subject-select');
    const timerTaskSel = document.getElementById('timer-task-select');
    if (timerSubSel) {
      timerSubSel.addEventListener('change', () => {
        timer.setContext(timerSubSel.value, timerTaskSel ? timerTaskSel.value : null);
      });
    }
    if (timerTaskSel) {
      timerTaskSel.addEventListener('change', () => {
        const chosenTask = state.tasks.find((t) => t.id === timerTaskSel.value);
        if (chosenTask && timerSubSel) {
          timerSubSel.value = chosenTask.subjectId;
          timer.setContext(chosenTask.subjectId, chosenTask.id);
        } else {
          timer.setContext(timerSubSel ? timerSubSel.value : null, null);
        }
      });
    }

    // Notes search & filter
    const noteSearch = document.getElementById('note-search-input');
    if (noteSearch) {
      noteSearch.addEventListener('input', (e) => {
        ui.notes.search = e.target.value;
        const pos = e.target.selectionStart;
        renderCurrentView({ skipAnim: true });
        const next = document.getElementById('note-search-input');
        if (next) {
          next.focus();
          next.setSelectionRange(pos, pos);
        }
      });
    }
    const noteSubFilter = document.getElementById('note-subject-filter');
    if (noteSubFilter) {
      noteSubFilter.addEventListener('change', (e) => {
        ui.notes.subjectFilter = e.target.value;
        renderCurrentView();
      });
    }

    // Note editor live draft tracking & save
    const noteForm = document.getElementById('note-editor-form');
    if (noteForm) {
      const titleInput = document.getElementById('note-title-input');
      const bodyInput = document.getElementById('note-body-input');
      const subjectInput = document.getElementById('note-subject-input');
      const wordCountEl = document.getElementById('note-word-count');
      const saveStatusEl = document.getElementById('note-save-status');

      const syncDraft = () => {
        const existing = ui.notes.selectedId ? state.notes.find((n) => n.id === ui.notes.selectedId) : null;
        ui.notes.drafts[draftKey()] = {
          title: titleInput.value,
          body: bodyInput.value,
          subjectId: subjectInput.value,
          pinned: ui.notes.drafts[draftKey()] ? Boolean(ui.notes.drafts[draftKey()].pinned) : Boolean(existing?.pinned)
        };
        if (wordCountEl) {
          const w = countWords(bodyInput.value);
          wordCountEl.textContent = `${w} word${w === 1 ? '' : 's'}`;
        }
        if (saveStatusEl) {
          saveStatusEl.textContent = 'Unsaved changes';
        }
      };

      titleInput.addEventListener('input', syncDraft);
      bodyInput.addEventListener('input', syncDraft);
      subjectInput.addEventListener('change', syncDraft);

      noteForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const title = titleInput.value.trim();
        if (!title) {
          titleInput.focus();
          return;
        }
        const body = bodyInput.value;
        const subjectId = subjectInput.value || state.subjects[0]?.id || '';
        const draft = ui.notes.drafts[draftKey()];
        const pinned = draft
          ? Boolean(draft.pinned)
          : Boolean(state.notes.find((n) => n.id === ui.notes.selectedId)?.pinned);
        const now = new Date().toISOString();

        const savedKey = draftKey();
        const existing = ui.notes.selectedId ? state.notes.find((n) => n.id === ui.notes.selectedId) : null;
        if (existing) {
          existing.title = title;
          existing.body = body;
          existing.subjectId = subjectId;
          existing.pinned = pinned;
          existing.updatedAt = now;
          showToast('Note saved', { type: 'success', duration: 2000 });
        } else {
          const created = {
            id: createId('note'),
            title,
            body,
            subjectId,
            pinned,
            createdAt: now,
            updatedAt: now
          };
          state.notes.unshift(created);
          ui.notes.selectedId = created.id;
          showToast('New note saved', { type: 'success', duration: 2200 });
        }

        delete ui.notes.drafts[savedKey];
        refresh();
      });
    }
  }

  function draftKey() {
    return ui.notes.selectedId || 'new';
  }

  /* ---------------- Global Event Delegation ---------------- */
  document.addEventListener('click', (e) => {
    const navTrigger = e.target.closest('[data-nav]');
    if (navTrigger) {
      e.preventDefault();
      navigate(navTrigger.getAttribute('data-nav'));
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;

    const action = actionEl.getAttribute('data-action');
    const id = actionEl.getAttribute('data-id');

    switch (action) {
      case 'close-modal':
        closeModal();
        break;
      case 'open-new-task':
        openTaskModal();
        break;
      case 'add-task-on-date':
        openTaskModal({ dueDate: actionEl.getAttribute('data-date') });
        break;
      case 'add-task-for-subject':
        openTaskModal({ subjectId: actionEl.getAttribute('data-subject') });
        break;
      case 'edit-task':
        openTaskModal({ taskId: id });
        break;
      case 'toggle-task':
        toggleTaskComplete(id);
        break;
      case 'delete-task':
        deleteTaskWithUndo(id);
        break;
      case 'focus-task':
        focusOnTask(id);
        break;
      case 'solo-focus-toggle':
        ui.soloFocus = !ui.soloFocus;
        renderCurrentView({ skipAnim: true });
        break;
      case 'finish-focus-task': {
        const task = state.tasks.find((t) => t.id === id);
        if (!task || !releaseActiveSession(null)) return;
        timer.setContext(task.subjectId, null);
        ui.soloFocus = false;
        if (!task.completed) toggleTaskComplete(task.id);
        break;
      }
      case 'start-quick-focus':
        navigate('timer');
        if (!timer.getSnapshot().isRunning) {
          timer.start();
        }
        break;
      case 'task-status-filter':
        ui.taskFilters.status = actionEl.getAttribute('data-value') || 'all';
        renderCurrentView();
        break;
      case 'reset-task-filters':
        ui.taskFilters = { status: 'all', subjectId: 'all', priority: 'all', sort: 'due', search: '' };
        renderCurrentView();
        break;
      case 'clear-completed-tasks': {
        const result = FF.actions.removeWhere(state, 'tasks', (t) => t.completed);
        if (!result.count) return;
        refresh();
        offerUndo(
          `Cleared ${result.count} completed task${result.count === 1 ? '' : 's'}`,
          result,
          'Completed tasks restored'
        );
        break;
      }
      case 'postpone-task': {
        const task = state.tasks.find((t) => t.id === id);
        if (!task) return;
        FF.rollover.postpone(task, todayISO());
        refresh();
        showToast('Moved to tomorrow. The due date is unchanged.', { type: 'info', duration: 2600 });
        break;
      }
      case 'block-day': {
        const offset = Number(actionEl.getAttribute('data-offset'));
        ui.planner.blockDate = offset ? addDaysISO(ui.planner.blockDate || todayISO(), offset) : null;
        renderCurrentView({ skipAnim: true });
        break;
      }
      case 'assign-block':
      case 'unassign-block': {
        const block = state.timeBlocks.find((b) => b.id === id);
        if (!block) return;
        const task = state.tasks.find((t) => t.id === actionEl.getAttribute('data-task'));
        block.taskId = action === 'assign-block' && task ? task.id : null;
        if (block.taskId) task.plannedDate = block.date;
        refresh();
        break;
      }
      case 'delete-block': {
        const result = FF.actions.removeWhere(state, 'timeBlocks', (b) => b.id === id);
        if (!result.count) return;
        refresh();
        offerUndo('Time block deleted', result, 'Block restored');
        break;
      }
      case 'planner-mode':
        ui.planner.mode = actionEl.getAttribute('data-value') || 'week';
        renderCurrentView();
        break;
      case 'planner-prev-week':
        ui.planner.weekStart = addDaysISO(ui.planner.weekStart, -7);
        renderCurrentView();
        break;
      case 'planner-next-week':
        ui.planner.weekStart = addDaysISO(ui.planner.weekStart, 7);
        renderCurrentView();
        break;
      case 'planner-today':
        ui.planner.weekStart = startOfWeekISO(todayISO());
        renderCurrentView();
        break;
      case 'timer-toggle':
        timer.toggle();
        break;
      case 'timer-reset':
        timer.reset();
        break;
      case 'timer-mode':
        if (!releaseActiveSession(null)) return;
        timer.setMode(actionEl.getAttribute('data-mode'));
        renderCurrentView();
        break;
      case 'apply-custom-timer': {
        const input = document.getElementById('timer-custom-minutes');
        const mins = Math.max(1, Math.min(120, Number(input?.value) || 25));
        if (!releaseActiveSession(null)) return;
        timer.setMode('focus', mins);
        renderCurrentView();
        showToast(`Focus timer set to ${mins} minutes`, { type: 'info', duration: 2000 });
        break;
      }
      case 'toggle-sound':
        state.settings.soundEnabled = !state.settings.soundEnabled;
        persist();
        renderCurrentView();
        break;
      case 'new-note': {
        ui.notes.selectedId = null;
        if (!ui.notes.drafts.new) {
          ui.notes.drafts.new = { title: '', body: '', subjectId: state.subjects[0]?.id || '', pinned: false };
        }
        renderCurrentView();
        const nt = document.getElementById('note-title-input');
        if (nt) nt.focus();
        break;
      }
      case 'select-note':
      case 'open-note':
        ui.notes.selectedId = id;
        if (ui.view !== 'notes') navigate('notes');
        else renderCurrentView();
        break;
      case 'toggle-note-pin': {
        const active = ui.notes.selectedId ? state.notes.find((n) => n.id === ui.notes.selectedId) : null;
        if (ui.notes.drafts[draftKey()]) {
          ui.notes.drafts[draftKey()].pinned = !ui.notes.drafts[draftKey()].pinned;
        } else if (active) {
          active.pinned = !active.pinned;
          active.updatedAt = new Date().toISOString();
          persist();
        }
        renderCurrentView();
        break;
      }
      case 'delete-note':
        deleteNoteWithUndo(id);
        break;
      case 'remove-subject': {
        if (!FF.actions.removeSubject(state, id)) return;
        if (timer.getSnapshot().subjectId === id) {
          timer.setContext(state.subjects[0].id, timer.getSnapshot().taskId);
        }
        refresh();
        openSettingsModal();
        break;
      }
      case 'export-data':
        exportStateJSON(state);
        showToast('Backup downloaded as JSON', { type: 'success' });
        break;
      case 'export-recovery':
        FF.storage.exportRecovery();
        break;
      case 'reset-demo-data': {
        if (!global.confirm('Replace all your data with demo data? A recovery copy is kept.')) return;
        const seeded = resetState();
        if (!seeded) {
          showToast('Reset cancelled: could not save a recovery copy.', { type: 'warning' });
          return;
        }
        adoptState(seeded);
        showToast('Demo data restored', { type: 'info' });
        break;
      }
    }
  });

  /* ---------------- Static Shell Controls ---------------- */
  document.getElementById('theme-toggle').addEventListener('click', toggleTheme);
  document.getElementById('sidebar-theme-btn').addEventListener('click', toggleTheme);
  document.getElementById('quick-add-task-btn').addEventListener('click', () => openTaskModal());
  document.getElementById('open-settings-btn').addEventListener('click', openSettingsModal);
  document.getElementById('profile-btn').addEventListener('click', openSettingsModal);
  document.getElementById('mobile-menu-btn').addEventListener('click', () => setMobileSidebar(true));
  document.getElementById('sidebar-close').addEventListener('click', () => setMobileSidebar(false));
  dom.sidebarOverlay.addEventListener('click', () => setMobileSidebar(false));
  dom.modalCloseBtn.addEventListener('click', closeModal);
  dom.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.modalBackdrop) closeModal();
  });

  /* ---------------- Keyboard Shortcuts ---------------- */
  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;

    if (e.key === 'Escape') {
      if (!dom.modalBackdrop.hidden) {
        closeModal();
        return;
      }
      setMobileSidebar(false);
      if (ui.soloFocus) {
        ui.soloFocus = false;
        renderCurrentView({ skipAnim: true });
      }
      return;
    }

    if (e.altKey && e.key.toLowerCase() === 't') {
      e.preventDefault();
      toggleTheme();
      return;
    }

    if (e.altKey && ['1', '2', '3', '4', '5', '6'].includes(e.key)) {
      e.preventDefault();
      const map = ['dashboard', 'tasks', 'planner', 'timer', 'progress', 'notes'];
      navigate(map[Number(e.key) - 1]);
      return;
    }

    if (!isTyping && dom.modalBackdrop.hidden) {
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openTaskModal();
      } else if (e.code === 'Space' && ui.view === 'timer') {
        e.preventDefault();
        timer.toggle();
      }
    }
  });

  global.addEventListener('beforeunload', (e) => {
    if (!Object.keys(ui.notes.drafts).length) return;
    e.preventDefault();
    e.returnValue = '';
  });

  /* ---------------- Bootstrap ---------------- */
  function init() {
    runRollover();
    hydrateIcons(document);
    applyTheme(state.theme);

    const hashView = (global.location.hash || '').replace('#', '').trim();
    if (VIEW_TITLES[hashView]) {
      ui.view = hashView;
    }

    updateChrome();
    renderCurrentView();
    showStorageNotice();
    if (state.activeFocus) {
      timer.restore(state.activeFocus);
      renderCurrentView({ skipAnim: true });
    }
    startLiveClock();
    initSpatialControls();

    // Initialize Three.js ambient galaxy & Nova 3D companion after first paint
    if (FF.scene3d) {
      requestAnimationFrame(() => {
        if (typeof FF.scene3d.initAmbient === 'function') FF.scene3d.initAmbient();
        if (typeof FF.scene3d.initCompanion === 'function') FF.scene3d.initCompanion();
      });
    }

    // Dismiss futuristic launch reveal smoothly
    const intro = document.getElementById('app-intro');
    if (intro) {
      setTimeout(() => {
        intro.classList.add('is-done');
        setTimeout(() => intro.remove(), 460);
      }, 420);
    }

    global.addEventListener('resize', positionNavPill);
  }

  init();
})(window);
