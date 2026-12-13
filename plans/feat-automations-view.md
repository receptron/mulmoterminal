# feat: Automations screen — read-only scheduler status (#4014)

## Goal

Show what the scheduler is doing without curl: every registered task (system + user), its last
run, result, next run, consecutive failures and error, and each task's runs today. Read-only.

## Decisions (made in #4014)

- Read-only. Uses the two routes that already exist — `GET /api/scheduler/tasks` and
  `GET /api/scheduler/logs` (`server/backends/scheduler/scheduler.ts`, `mountSchedulerRoutes`).
  No server change. Run-now / enable / create / delete are a separate issue.
- A new feature-menu screen, `/automations`, beside Processes and Usage. Named after MulmoClaude's
  Automations screen (`packages/mulmoclaude/src/plugins/scheduler/`), with its wording
  (ja 「自動化」, en "Automations").

## Decisions taken here (the issue left them open)

- **Order**: failing tasks first, then by kind (user, skill, other system, feed refresh).
- **Feed refresh**: one task per saved directory, so dozens of rows. Collapsed into one group
  row (count, failing count, latest run, soonest next run); opening it lists the directories.
- **Refresh**: read on open, plus a refresh button. No polling: the built-in tasks run hourly or daily, and a user who wants a newer view presses Refresh. Only the newest read is kept, so a click during a slow read is not lost; an open row reads its history again whenever a refresh hands it a new snapshot.
- **Daily times** are UTC on the wire (`@receptron/task-scheduler`: "All times are UTC") and shown
  in the viewer's zone, as MulmoClaude does.
- **History key**: a user task is listed under its own id but logged under `user.<id>`. The
  history is asked for by `state.taskId`, which the server fills from the same id it logs under,
  so the UI does not re-derive the server's rule.

## Shape

- `common/schedulerTasks.ts` — the wire shapes and `readSchedulerTasksBody` /
  `readSchedulerLogsBody`. A malformed row is dropped, not the whole list (the server mirrors
  `tasks.json` without validating it).
- `src/composables/automationRows.ts` — pure: task kind, failing, grouping + order, schedule
  description. Tested in both directions.
- `src/composables/automationsApi.ts` — the two reads; `null` is "could not read".
- `src/composables/useAutomationsView.ts` — navigation seam, same as `useUsageView`.
- `src/components/automations/AutomationsOverlay.vue` — the screen.
- Registered everywhere a screen is: router, overlay origin, screen tabs, palette, feature menu,
  toolbar, `App.vue`, the `screen-automations` keymap action, i18n in all five languages.

## Found while verifying

- **History is one UTC day.** `GET /api/scheduler/logs` calls `queryLog` from
  `@receptron/task-scheduler`, which reads only the log file for `opts.date ?? today` ("single-day
  query for now"), and the route passes no date. So a task's history here is its runs since 00:00
  UTC, and the screen says so. Reading older days is a change to the route (or the library) and
  is left for a follow-up.
- **A first boot files `lastRunAt` with no result** (the seed that stops catch-up from firing for
  windows before the task existed). That is not a run, so `lastRun()` ignores it.

## Decisions taken in review

- **A `skipped` result is not a failure.** The engine files `skipped` for a catch-up window it chose
  not to replay, which is what a sleeping laptop produces; turning that red would teach the user to
  ignore red. #4014 wrote "not success", before this was known. `consecutiveFailures` still marks a
  task whose last result reads `skipped` after real failures.
- **User tasks are what the file says, not what is registered.** The route re-reads `tasks.json` on
  every call, while the scheduler registered it at startup. The intro says changes apply on restart,
  and a user task the scheduler would refuse (blank prompt, invalid schedule) is flagged as such,
  using the server's own rules.
- **History is the newest runs today, capped**: the heading names both limits.
- **Next run is computed, never read from state.** The saved `nextScheduledAt` outlives a schedule
  edit and a server that was down, and three review rounds each found one more way it goes stale.
  So "Next" is `nextWindowAfter(current schedule, moment of the read)` — the engine's own function,
  from `@receptron/task-scheduler` (pure, no I/O, so it is safe in the client) — and only for a task
  that is switched on, accepted by the scheduler and has a readable schedule. State is no signal of
  registration (core answers an unknown id with an empty state), so it is not consulted. A user
  task's schedule is the file's: an edit not yet picked up by a restart shows the new schedule and
  its next window, which the intro covers; checking it needs the route to expose registered
  definitions, a server change outside this read-only issue.

## Out of scope

- Any write operation, `tasks.json` reload, scheduled skills (#4015).
