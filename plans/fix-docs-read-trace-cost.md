# The docs-read trace slows every test run (#3951)

## Problem

`test/support/setup-docs-read-trace.ts` (#3837) is in `setupFiles` for every run: code PRs, main,
Windows, macOS and local `yarn test`. Its answer is used in one place only: deciding what ubuntu's
docs-only leg runs. vitest's summary on the ubuntu shards shows the setup share rising sharply from
the first run that has the file.

`perf-ci-docs-only-test-subset.md` says the wrappers are installed "once per worker process". Under
vitest 5 with `isolate: true` (the default here) every spec file gets a fresh worker, so the setup file
runs again for each one: it wraps `fs` and calls `syncBuiltinESMExports()`, and it loads
`docsScope.ts`, which imported `typescript` at module scope for `ts.preProcessFile`. So every spec
file loaded the TypeScript compiler.

## Change

1. **Install the trace only on a Linux CI run.** `runsDocsReadTrace(platform, env)`
   (`test/support/docsTraceRun.ts`) is the condition `CHECK_STALE` already used. `vitest.config.ts`
   adds the setup file only when it holds, and the setup file's `CHECK_STALE` uses the same function.
   Windows, macOS and local runs leave `fs` untouched.
2. **Load TypeScript only for a spec that can import a docs path.** The import scanner
   (`relativeImportSpecifiers`, `importedDocsPaths`, `docsImportingModules`) moves to
   `test/support/docsImports.ts`, so `docsScope.ts` no longer imports `typescript`. The setup file
   runs `mayImportDocs(source)` first and imports `./docsImports` dynamically only when it is true.

## Key decisions

- `mayImportDocs` is a necessary condition, not a heuristic. A spec sits outside `docs/` and
  `plans/`, so a specifier that resolves into the scope must contain `docs/`, `plans/` or `.md`,
  unless it is spelled with an escape: the TypeScript scanner decodes `docs`. A backslash
  separator is accepted too, so the filter does not depend on the platform.
- Verified as behaviour-preserving with a throwaway differential harness: old (always scan) against
  new (prefilter, then scan) over every spec in the repo plus generated sources, with zero
  mismatches. Each of the three alternatives of the regex, removed on its own, produced mismatches.
  What it left behind is in `docsScope.spec.ts`: an exhaustive generator over spec roots, depths,
  climb counts, targets and import forms, plus a sweep of every code file in the repo.
- Option 3 of the issue (move the check to its own job) was not taken. The trace has to run inside
  the specs it judges, so a separate job would run the whole suite again.

## Not covered

- The per-call `record()` and the per-file wrapping still cost something on the ubuntu legs.
- Locally, a spec that reads docs without being listed is now reported by CI, not by `yarn test`.
