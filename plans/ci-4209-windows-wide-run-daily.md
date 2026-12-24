# ci: run the wide Windows workflow daily, not on every push to main (#4209)

## Problem

Pull-request jobs wait for a runner longer than they run. `windows-daily.yaml` also ran on every push to
`main` that touched code: two of the longest jobs in the repository per merge, often cancelled by the
next merge, and mostly repeating what the pull request had just run.

## Change

- `windows-daily.yaml` runs on its schedule, on a manual dispatch, and on a push to `main` that changes
  `yarn.lock`.
- The lockfile push stays because `windows-pr.yaml` restores `node_modules` and Chrome from the caches
  this workflow saves on `main`; a pull request cannot use a cache another pull request saved.

## Trade-offs

- A failure only the wide run sees (Node 26, lint, typecheck or build on Windows) is found up to a day
  after the merge. The scheduled run files an issue when it fails; a push run never did.
- `ci.yml` still installs and boots the package on Windows on every push to `main`.

## Verification

actionlint. After merge: a push without `yarn.lock` starts no `Windows (daily)` run.
