# fix: the Windows daily job is cut off by its own time limit (#3945)

## Problem

`windows-daily.yaml`'s `lint_test_windows` was cancelled on many pushes to `main`, on one Node leg or
both. The cancelled `Test` step was not hung: in the run on `93c23da34` (Node 24) it was still
finishing spec files a second before the cancel, most of the suite done. The job had reached
`timeout-minutes`.

## Cause

One job runs install, lint, typecheck, build and the whole suite, unsharded, one after another,
under a limit set when the workflow was added and the suite was far smaller. On a slow runner the
total passes it; on a fast one it does not, so the same commit can pass on one leg and be cut off on
the other. Read the step times with
`gh run view <run id> --json jobs -q '.jobs[].steps[] | [.name, .startedAt, .completedAt]'`.

Some cancellations are `cancel-in-progress` replacing a run with a newer push; those are intended.

## Fix

Raise `timeout-minutes` to 45. It is a daily job on trusted code, so a longer budget costs nothing a
pull request waits on. Sharding the suite as `windows-pr.yaml` does would be faster but is a larger
change; not done here.

## Not in this change

A Library spec ("lists the conversations by day and reads the first one") once failed on time on
this job's Node 24 leg (`1ea9aa1ae`), a slow-runner flake, separate from the cut-off.
