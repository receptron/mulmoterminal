# CI failure rate in repository insights (#4124)

The last of the metrics #4124 asked for. Deploys came in #4126; this adds the CI failure rate, and
the review notes #4126 left for later.

## What is counted

- Every workflow's runs, on two lines: `push` runs on the default branch, and `pull_request` runs.
  Everything else (schedule, workflow_dispatch, pull_request_target, pushes to other branches,
  which is where probes and feature branches run) is on neither line. It is kept together as
  `other`: a later rule can use that bucket whole, but telling those triggers apart needs a re-read.
- A failure is `failure`, `timed_out` or `startup_failure`; a success is `success`. Everything else
  (cancelled, skipped, neutral, action_required, stale, still running) is in neither the runs nor
  the failures, so a superseded run that was cancelled does not lower the rate.
- The store keeps counts per UTC day, per line, per conclusion, so which conclusions count as a
  failure is decided in the report and can change without a re-read (`common/repoInsightsRules.ts`).
  Which line a run is on is decided when it is read.

## How it is read (`server/git/insights-ci.ts`)

GitHub's `actions/runs` stops at 40000 runs unfiltered and 1000 for one `created` filter, and its
range filters are unreliable over large spans (measured: a month gives 0 or a capped 2500). A
single day's filter agrees with the unfiltered list except for the fork runs below, and the hours
of a day add up to it (eight 3-hour windows summed to the day's total). So:

- each day is asked for on its own; a window over 1000 runs is halved, again and again down to a
  second (a busy repository has hours over 1000), and the halves' distinct runs must be at least
  the window's count (that count can be capped, and a run created meanwhile can only add); a
  window listed whole must list exactly its count, or the day fails. A window over the limit is
  split on its first page, without reading the rest;
- the first day is found by halving the span since Actions opened with `created=<day` and
  `per_page=1`, which is reliable for zero against not;
- days older than a week are settled and never read again; the week before today is read every
  sync, because a run can be re-run (a re-run later than that is missed);
- until a day is settled, every sync starts from the first run day found again, or from an
  earlier day still kept, so a first day that failed is not skipped and a run deleted from a kept
  day leaves the count;
- at most `MAX_DAYS_PER_SYNC` days and four requests at a time in one CI read, however the days
  nest. A failed day is retried once; every request is one page (never `--paginate`), and after a rate limit no further request is started in that read, a window's later pages included
  (a sync whose commit is refused reads once more, from the newer file, with a fresh budget). Reading stops after the batch that
  holds the first failed day, and no new reading from that day on is applied (days kept from
  earlier reads stay), so the days kept run unbroken to `readThrough`, which the tiles and the chart name;
- a day with no runs is not kept.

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
