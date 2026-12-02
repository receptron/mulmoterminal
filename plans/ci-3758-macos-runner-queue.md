# ci: stop PRs queueing for macOS runners (#3758)

## Problem

PR CI wall-clock was mostly time spent WAITING for a macOS runner, not running jobs. receptron is a
public Free org, so concurrent macOS jobs are capped org-wide. One `ci.yml` run asked for four
(three test shards + `package-smoke`), and every push to `main` asked for the same four again and
was never cancelled.

Measure with the job-level timestamps, not the run's:

```bash
gh api repos/receptron/mulmoterminal/actions/runs/<run-id>/jobs \
  --jq '.jobs[] | "\(.name)\tqueue=\(((.started_at|fromdate)-(.created_at|fromdate)))s\trun=\(((.completed_at|fromdate)-(.started_at|fromdate)))s"'
```

## Change (all in `ci.yml`)

- `test`: a `push` runs ubuntu only. A pull request still runs ubuntu + macOS, sharded as before.
- `package-smoke`: pull requests and pushes run ubuntu + Windows. macOS runs on `schedule` /
  `workflow_dispatch` only.
- `ci.yml` gains a daily `schedule` (19:00 UTC, an hour after `windows-daily.yaml`) and
  `workflow_dispatch`. Those run the full matrix, macOS included, so no second copy of the smoke
  script exists.
- The concurrency group includes the event name, so a pending push to `main` cannot displace the
  daily run (a group keeps only the newest pending run).

- The puppeteer cache in `test` is keyed on the resolved `puppeteer-core` version(s) read from
  `yarn.lock`, not on the lockfile's hash. A pull request reads only its own and `main`'s caches,
  and `main` now saves a macOS cache only on the daily run, so a lockfile key would make every PR
  opened after an unrelated dependency change download Chrome again on macOS (the download that
  hung in #3030). `restore-keys` was rejected: each restore carries old Chromes forward and the
  cache grows with every puppeteer bump. `node_modules` already falls back by prefix.

## Rejected

- Fewer macOS test shards: fewer runners per PR, but each macOS job gets longer.
- Cancelling superseded `main` pushes: the older commit then has no result at all.

## Trade-off accepted

- A macOS-only install break (#3693's class) is found up to a day after merge, not before it.
- A macOS-only test break that came from a merge with main (rather than the PR itself) is found by
  the daily run.

The daily run has no automatic failure route beyond GitHub's own failure notification, the same as
`windows-daily.yaml`.

## Verification

`actionlint` on the workflow. The real check is CI: this PR should show macOS test shards and
no `package-smoke (macos-latest)`; the next push to main should show no macOS job; a manual
`workflow_dispatch` should show all of them.
