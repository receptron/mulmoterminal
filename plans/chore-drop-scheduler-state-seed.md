# Drop the host-side scheduler state seed

`@mulmoclaude/core@7.13.2` gives a never-run system task its starting point inside `initScheduler`,
under the state lock (receptron/mulmoclaude#3843, #3842). MulmoTerminal's own
`scheduler-state-seed.ts` did the same before `initScheduler`, but outside the lock, so it could
overwrite a peer's write. With core doing it, the host copy is removed.

- Bump `@mulmoclaude/core` to `^7.13.2`.
- Delete `server/backends/scheduler/scheduler-state-seed.ts` and its spec; `startSystemTaskScheduler`
  calls `initScheduler` directly.
- `scheduler-adapter.spec.ts` now checks, against the real core, that a first boot records a starting
  point (`lastRunAt` set, `totalRuns` 0); the "earlier boot" state is written directly.
- `scheduler.spec.ts` drops its seed test (it mocks `initScheduler`, so it can no longer see a seed).
- `scheduler-reconcile.spec.ts`: core 7.13.2's first tick does not run a window that began before the
  process started, so the in-flight-run test ticks one interval ahead.

Follow-up to #4040 (the deferred "seed outside the lock" item).
