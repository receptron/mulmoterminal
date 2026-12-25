# Report a scheduled run whose jobs never got a runner (#4334)

## Problem

`report-failure` ran on `(failure() || cancelled()) && github.event_name == 'schedule'`. When GitHub
has no macOS runner, it cancels the job without starting it. The run then ends `failure`, but the
report job is skipped: `cancelled()` is about the whole run, and `failure()` did not come out true.
Seen on scheduled `CI` runs 51199485351 and 51465063338.

## Change

- `ci.yml` and `windows-daily.yaml`: the report job runs on every scheduled run (`always()`).
- `report-scheduled-failure.yaml` decides from the run's own job list. Every job that is not
  `success` or `skipped` is reported; when there is none, nothing is filed.

## Key decisions

- **The jobs' conclusions, not `needs.*.result`.** The API reports these jobs as `cancelled`. What
  `needs.*.result` holds in this case is not recorded anywhere, and it cannot be provoked.
- **What is fine is listed, not what is bad**, so an outcome nobody thought of is reported.
- **A run cancelled after all its jobs passed is no longer reported**: nothing was left untested.
- The runner shortage itself is not addressed.

## Verification

- `test/scripts/report-scheduled-failure.spec.ts` runs the workflow's script with a fake `gh`, and
  checks that each scheduled workflow calls it after all its other jobs.
- The script against the two real runs above and a green one, with only the writing `gh` calls replaced.
- Not exercised: a real scheduled run, which happens only on the default branch.
