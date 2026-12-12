# Report a failed or cancelled scheduled run as an issue (#3952)

## Problem

macOS is tested only by `ci.yml`'s scheduled run, and Windows lint/typecheck/build only by
`windows-daily.yaml`. Neither had a step that reports a failure, so a red night was seen only by
someone who opened the Actions tab.

`windows-daily.yaml` also shared one concurrency group (`windows-daily-<ref>`, cancel-in-progress)
between its schedule and its pushes to `main`. The scheduled run on 12-09 (48220900895) was
cancelled 5 seconds after push run 48226995358 started. So a push to main cancels the only
nightly Windows run.

## Change

- `.github/workflows/report-scheduled-failure.yaml` (`workflow_call`): one job with `issues: write`
  and `actions: read`. It lists the run's failed, cancelled or timed-out jobs, then comments on the
  open issue titled `<workflow>: scheduled run failed`, or files that issue if none is open.
- `ci.yml` and `windows-daily.yaml` call it from a final `report-failure` job:
  `needs: [every job]`, `if: (failure() || cancelled()) && github.event_name == 'schedule'`.
- `windows-daily.yaml`'s concurrency group includes `github.event_name`, the shape `ci.yml`
  already uses, so a push no longer cancels the scheduled run.

## Key decisions

- **A cancelled run counts.** The 12-03 `ci.yml` failure was two macOS legs cancelled, and a job
  timeout ends that way. That is only useful once pushes stop cancelling the schedule, which is
  why the concurrency change is in the same PR.
- **No label.** The proposal's `ci` label does not exist in the repository, and
  `gh issue create --label` fails on a missing label. The issue is found by its exact title.
- **Title matching is exact.** `gh issue list --search` is fuzzy, so the result is filtered again
  with `select(.title == env.TITLE)`. A failure of that lookup is not swallowed: a swallowed
  error would file a new issue every night.
- **One reusable workflow, not two copies** of the same script.

## Verification

- `actionlint` on the three files. Its only finding (SC2016 in `package-smoke`) is already on main.
- The script, with `gh issue create/comment` replaced by `echo`, run against the real runs
  47191583452 (`ci.yml`, 12-03) and 48220900895 (`windows-daily`, 12-09): each would create an
  issue listing the cancelled jobs. Against the exact title of an open issue it would comment on
  it, and against a title that only fuzzy-matches open issues it would create one.
- Not exercised: a real scheduled run, which happens only on the default branch after merge. The
  first red night after merge, or a temporary dispatch with the `schedule` condition relaxed, is
  the end-to-end check.
