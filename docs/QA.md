# Manual QA checklist

Export a backup from Preferences first. Serve with `python -m http.server 5500`.

## Upgrade and persistence
- [ ] Open the upgraded app where you used the old one: tasks, notes and name are still there.
- [ ] Export, Restore Demo Data, then Import: your data returns.
- [ ] Import a random text file: clear error, nothing changes.
- [ ] In DevTools, set `focusflow_state_v2` to `{broken`, reload: warning shown, "Download recovery data" appears in Preferences.

## Dates and carry-over
- [ ] Add a task with a past due date and planned day, reload: it moves to today, the due date stays red, "Carried ×1" shows.
- [ ] Reload again: still ×1.
- [ ] "Tomorrow" moves it out of today's column in the planner.

## Focus mode
- [ ] Start from a task: only the timer and task are visible; `Esc` exits.
- [ ] Reload while running: time continues. Reload while paused: time is unchanged.
- [ ] Start a second task while one is active: you are asked before it is discarded.
- [ ] Subject and task dropdowns lock on Start and unlock on Reset.
- [ ] Let a session finish: logged once (check Progress).

## Time blocks
- [ ] Overlapping or backwards times are rejected.
- [ ] A high-energy task is not suggested for a low-energy block.
- [ ] Assign, Focus, Unassign, Delete and Undo work.

## Undo and notes
- [ ] Clear Completed, add a task, Undo: both old and new tasks exist.
- [ ] Type in a note, open another, come back: the draft is still there.

## Also check
- [ ] Phone width, light theme, completion chime.
