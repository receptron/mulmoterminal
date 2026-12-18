# CI failure rate in repository insights (#4124)

The last of the metrics #4124 asked for. Deploys came in #4126; this adds the CI failure rate, and
the review notes #4126 left for later.

## What is counted

- Every workflow's runs, on two lines: `push` runs on the default branch, and `pull_request` runs.
  Everything else (schedule, workflow_dispatch, pull_request_target, pushes to other branches,
  which is where probes and feature branches run) is on neither line. It is kept as `other` so a
  later rule can use it without reading again.
- A failure is `failure`, `timed_out` or `startup_failure`; a success is `success`. Everything else
  (cancelled, skipped, neutral, action_required, stale, still running) is in neither the runs nor
  the failures, so a superseded run that was cancelled does not lower the rate.
- The store keeps counts per UTC day, per line, per conclusion, so the rule above is applied in
  the report and can change without a re-read (`common/repoInsightsRules.ts`).

## How it is read (`server/git/insights-ci.ts`)

GitHub's `actions/runs` stops at 40000 runs unfiltered and 1000 for one `created` filter, and its
range filters are unreliable over large spans (measured: a month gives 0 or a capped 2500). A
single day's filter is exact, and so is an hour's (eight 3-hour windows summed to the day's total).
So:

- each day is asked for on its own; a day over 1000 is asked by the hour; a window whose distinct
  runs do not equal GitHub's count is a failed day;
- the first day is found by halving the span since Actions opened with `created=<day` and
  `per_page=1`, which is reliable for zero against not;
- days older than a week are settled and never read again; the week before today is read every
  sync, because a run can be re-run;
- at most `MAX_DAYS_PER_SYNC` days per sync, four requests at a time, a failed day retried once.
  A failure keeps the days read and settles only up to it;
- a day with no runs is not kept; `readThrough` records how far the reading got.

Known gap, measured on receptron/graphai (602 runs): three runs of one fork's pull request are in
the unfiltered list and not in their day's filtered one. Two were waiting for approval
(`action_required`, outside the rate either way); one succeeded.

## Shown

Two tiles (all-time rate with "failures of runs") and one monthly line chart of both rates in
percent; a month without runs is a gap. Before a sync read any runs, the tiles say so and there is
no chart, as with deploys.

## From the #4126 review

- N5: `package.json` is read with the raw media type, since the default answer has no content
  for a file over 1 MB.
- N6: the tag query's `after:$endCursor` and `pageInfo{hasNextPage endCursor}` are pinned.
- N7: the failure banner no longer says GitHub; the error itself names the source.
- N2/N3: the guide and the sync header say which parts are read whole and which from where the
  last read stopped.
