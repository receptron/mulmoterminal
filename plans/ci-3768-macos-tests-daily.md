# ci: run macOS tests daily instead of on every pull request (#3768)

## Problem

After #3758 a push to main runs no macOS job, but every pull request still ran three macOS test
shards against the org-wide macOS cap. With several pull requests open at once those shards were the
last checks by far: on PR #3766 every other check was green while its macOS shards had not started
after about fifty minutes.

## Change (`ci.yml`)

- `test`: ubuntu on `pull_request` and `push`; ubuntu + macOS on `schedule` and `workflow_dispatch`.
  Together with #3758, no pull request or push runs any macOS job.
- Comments that described macOS on pull requests are rewritten. The docs-only gate step stays: it
  still gates a second platform, though macOS now runs only where changed-scope answers `code=true`.

## Trade-off accepted

A macOS-only test failure (node-pty prebuilds, tmux, platform branches) is found by the daily run, up
to a day after merge, the same way Windows lint/typecheck/build is found by `windows-daily.yaml`. A
manual `workflow_dispatch` on a branch runs the macOS leg before merge when a change is
platform-sensitive.

## Verification

actionlint. On the PR: no `test (macos-latest, *)` job. After merge, a `workflow_dispatch` on main
should show the three macOS shards and the macOS package-smoke.
