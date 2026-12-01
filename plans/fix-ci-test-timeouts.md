# fix: two CI timeouts that are not about the code under test (#3733)

## What failed

- macOS: a `test/server/config/` route spec timed out on its first test (`header-button-routes`,
  earlier `cwd-presets-notify`).
- Windows daily: `worktrees.spec.ts` timed out in the `beforeEach` that builds a real git repo.

## Causes

1. Twelve specs import `server/config/config-routes.js` after `vi.resetModules()`, inside a test,
   because the module reads HOME when it is evaluated. The first test to get there pays for
   transforming the whole graph against `testTimeout`. Measure with
   `npx vitest run <spec> --reporter=verbose`: the first test is two orders of magnitude slower
   than its siblings.
2. Git-spawning hooks run on the default `hookTimeout` while the tests beside them already have
   `GIT_TEST_TIMEOUT_MS`.

## Fix

1. `test/helpers/warmImport.ts`: `warmUnderScratchHome(load)` imports the module once at module
   scope with HOME on a scratch directory. Collection has no timeout, and `resetModules` keeps the
   transforms, so each test pays only evaluation. Applied to every spec that re-imports
   `config-routes`.
2. Every `beforeEach` / `beforeAll` that spawns git gets the budget its file already uses
   (`GIT_TEST_TIMEOUT_MS`, or `REAL_GIT_TIMEOUT_MS` in `files-search-route`), following
   `worktree-session-limit.spec.ts`.

## Left out

The other specs that re-import after `resetModules` were measured too; their first test stays
far below the timeout, so they are unchanged.
