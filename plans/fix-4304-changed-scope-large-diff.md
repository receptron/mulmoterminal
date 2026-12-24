# fix: changed-scope calls a very large code change "only docs" (#4304)

## Problem

`printf … | grep -qvE …` under `pipefail`: `grep -q` exits at the first match, and when the list does
not fit the pipe buffer, `printf` dies of SIGPIPE. The pipeline then fails although a code file
matched, the action answers `code=false`, and the jobs that ask it finish green without running.

## Change

- `.github/actions/changed-scope/action.yml`: drop `-q`, so `grep` reads the whole list, and answer
  `code=false` only when `grep` reports that no line was selected. Any other failure runs everything.
- `git diff --no-renames`: a code file moved into `docs/` was listed only under its new path.
- `test/scripts/changed-scope-action.spec.ts` runs the action's own script, taken from the file, with
  `git` replaced by a function that prints a list: small and large, code first, last and absent, not a
  pull request, an unreadable diff, and a failing `grep`. Moves run against a real git repository. Skipped on Windows, where there is no `/bin/bash`.
- `test/support/docsScope.spec.ts` pins the pattern as text, so its expectation follows the new line.
