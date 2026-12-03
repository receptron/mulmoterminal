# On a docs-only PR, run only the specs that read docs (#3835)

## Problem

`.github/actions/changed-scope` already lets a pull request that touches only `docs/`, `plans/`
or `*.md` skip lint/typecheck/build, the package smoke and every extra platform. The ubuntu test
leg still ran the whole suite in three shards, because some specs read those files. Only those
specs can react to such a change.

## Change

- `test/docs-reading-specs.txt` lists the specs that read a docs-scope file.
- In `ci.yml`, on a docs-only PR the ubuntu shard 1 runs `yarn test <listed specs>`; shards 2 and
  3 skip. A code PR runs exactly as before.
- `test/support/setup-docs-read-trace.ts` (a global setup file) keeps the list honest. It wraps
  the `node:fs` read/readdir/open/stat/exists functions once per worker process, refreshes the
  ESM named exports with `syncBuiltinESMExports()`, and records every repo path in the docs scope
  a spec file touches — at module scope too, since it installs when the setup file is evaluated,
  before the spec is collected. It also scans the spec's own relative imports (`?raw`, JSON).
  After the file:
  - reads docs, not listed -> fail, naming the paths and the list file;
  - listed, read nothing -> fail, but only on Linux in CI (a platform skip or a `-t` filter makes
    a real reader look idle anywhere else; the list exists for the ubuntu leg).
- `test/support/docsScope.ts` holds the pure decisions; `docsScope.spec.ts` covers them and pins
  three repository facts: the pattern equals the one in `changed-scope`, the list is non-empty and
  every entry exists, and no non-spec module (application code or a test helper) imports a docs
  file (the trace sees a spec's own imports, not ones made through modules it imports).

## Decisions

- **List + guard over a directory cut.** Docs readers live far outside `test/docs/`
  (`test/server/skills`, `test/scripts/factsJson`, settings coverage, server code that reads
  `docs/` at runtime). A hand list alone would drift with nothing failing.
- **Runtime trace over a static grep.** Specs reach docs through server code a grep cannot follow.
- **Code PRs run the full suite**, so a new or changed spec is judged on the PR that introduces it.
- **Over-inclusion is the safe direction**: existence/stat checks count as reads.

## Not covered

- A docs file imported (vite `?raw`/JSON) by a non-spec module — application code or a test
  helper — rather than by a spec: refused by the repository check instead of traced.
- Reads in a child process a spec spawns (the trace is in the worker only).
