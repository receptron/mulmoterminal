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
- **Refresh**: read on open, plus a refresh button. No polling — runs land at most hourly.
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

## Out of scope

- Any write operation, `tasks.json` reload, scheduled skills (#4015).
