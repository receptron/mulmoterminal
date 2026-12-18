# feat: per-repository development insights (#4124)

## Goal

A full-screen view per GitHub repository showing how it has been developed since its first
issue and PR (commits themselves are not walked): issues and PRs per month, time to close / merge, PRs per issue, review comments, the
reason for each change, bugs and regressions. The raw facts live in
`~/.mulmoterminal/repo-stats/<owner>__<repo>.json` and are refreshed incrementally.

CI failure rate and deploy counts (releases / tags / npm) are a follow-up PR: they come from
other APIs (Actions runs, releases, the npm registry) and are separable.

## Shape

```
gh api graphql ──► server/git/insights-parse.ts   (pure: GraphQL node → record)
                   server/git/insights-fetch.ts   (one page through `gh`)
                   server/git/insights-sync.ts    (incremental walk, single-flight per repo)
                   server/git/insights-store.ts   (JSON file read / atomic write)
                   server/routes/insights-routes.ts
                   server/backends/scheduler/repo-insights-task.ts  (system.repo-insights)
common/repoInsights.ts        store schema (zod) + report wire types
common/repoInsightsRules.ts   pure classification (reason, bug, severity, regression)
common/repoInsightsReport.ts  pure aggregation store → monthly report
src/components/RepoInsights*.vue, composables/useRepoInsightsView.ts, i18n/repoInsights/*
```

## Decisions

- **Raw facts are stored, metrics are derived.** The file holds one record per issue / PR;
  the report is derived from it, cached per store and month. A rule change needs no re-fetch, except the
  regression keyword match, which is stored as a boolean so PR bodies are not kept on disk.
- **Incremental by `updatedAt`.** Issues and PRs are walked newest-updated first and the walk
  stops at the first node older than the previous sync's high-water mark.
- **What each walk is trusted for.** A walk that reaches the end of a connection read all of it:
  it covers the connection when the distinct nodes it read, older ones included, number what the
  last page counted, and those nodes replace the records; nothing stored makes up a difference. A
  walk that stopped at the mark relies on GitHub's ordering (every node updated since the mark comes
  before the first older one); a count cannot check that, so it is used only to see that something
  left, and then the same sync reads everything. A failed walk keeps its mark; one that read
  everything and does not add up clears it and the sync reports a failure. This replaced four rounds
  of patching named cases (review F7, F8, R1, round-3 F1, round-4 F1/F2) with a statement of
  what each kind of walk can prove.
- **One writer at a time across processes.** A sync commits under the store file's lock and only if
  the file still holds exactly what the sync started from (read from disk, not from the poll cache); otherwise it is redone once from the
  newer file, and a second refusal is reported as a failure.
- **Which repos.** The same set the GitHub view shows — configured repos plus the GitHub repos
  a terminal is open in — and the repos that already have a stats file. Only a plain
  `owner/repo` is accepted, and a file is read only when the repo it names matches its filename.
  The query names the repo; the server's own state decides it may.
- **Whole pages or nothing.** A page missing its paging, size or any node's identity fails, so a
  walk never calls itself complete over something it did not see. A walk from the mark that no
  longer adds up (a deleted or transferred issue) is followed by a full walk in the same sync.
- **Nested lists are one page.** Labels and closing links are read up to 100 (GraphQL's largest
  page) with their `hasNextPage`; a record past that is stored `truncated`, and the report counts
  and shows those rather than paging per record or failing the walk.
- **What is stored.** Number, title, state, labels, dates and counts. Not bodies (reduced to the
  regression boolean), comments or authors. Closing-issue links are kept only when the issue is
  in the same repository (a `Fixes other/repo#1` would otherwise count as this repo's #1).
- **Refresh.** Opening a repo's view starts a sync (the view polls while it runs). A system
  task refreshes, on an interval, only the repos that already have a stats file — opening the
  view once is the opt-in, so nothing is fetched for a repo nobody looked at. The task is behind
  `repoInsightsRefreshEnabled` (default on, Settings → Sessions), like the feed and calendar
  tasks, so "no system task at all" stays reachable; a failed refresh is recorded against it.
- **Classification** (measured on this repo: labels are sparse, title prefixes are not):
  - reason = PR title prefix (`feat` / `fix` / `refactor` / `docs` / `chore` / `perf` / `test` / `ci`, else `other`)
  - bug issue = label `bug`, or title `fix:` / `bug:`
  - bug-fix PR = title `fix:`
  - severity = label `minor` / `normal` / `major`, else unclassified
  - regression = label `regression`, or a bug issue / bug-fix PR whose body matches the
    regression keywords, a fix PR also by the body of an issue it closes (an estimate, labelled
    as such in the view)
- **Review comments** = review threads + changes-requested reviews + conversation comments,
  each kept separately.
- **Time metrics** are median and 90th percentile in days, by the month the item closed / merged.
- **PRs per issue** counts merged PRs only, over the closed issues at least one merged PR names.
- **Months run through the current month**, so "last 12 months" ends today. Severity has no
  monthly figure and is labelled all-time.
- **Every chart has a table view** (a native button and HTML table), the accessible way to its
  numbers.

## Not in this PR

- CI failure rate, deploy counts (follow-up).
- Per-repo override of the classification rules.
