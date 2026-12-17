# feat: per-repository development insights (#4124)

## Goal

A full-screen view per GitHub repository showing how it has been developed since its first
commit: issues and PRs per month, time to close / merge, PRs per issue, review comments, the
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
                   server/backends/scheduler/system-tasks.ts  (system.repoInsights)
common/repoInsights.ts        store schema (zod) + report wire types
common/repoInsightsRules.ts   pure classification (reason, bug, severity, regression)
common/repoInsightsReport.ts  pure aggregation store → monthly report
src/components/RepoInsights*.vue, composables/useRepoInsightsView.ts, i18n/repoInsights/*
```

## Decisions

- **Raw facts are stored, metrics are derived.** The file holds one record per issue / PR;
  the report is recomputed on every read. A rule change needs no re-fetch, except the
  regression keyword match, which is stored as a boolean so PR bodies are not kept on disk.
- **Incremental by `updatedAt`.** Issues and PRs are walked newest-updated first and the walk
  stops at the first node older than the previous sync's high-water mark. The mark is only
  advanced after a complete walk, so a failed sync re-walks rather than leaving a gap.
- **Which repos.** The same set the GitHub view shows: configured repos plus the GitHub repos
  a terminal is open in. The query names the repo; the server's own state decides it may.
- **Refresh.** Opening a repo's view starts a sync (the view polls while it runs). A system
  task refreshes, on an interval, only the repos that already have a stats file — opening the
  view once is the opt-in, so nothing is fetched for a repo nobody looked at.
- **Classification** (measured on this repo: labels are sparse, title prefixes are not):
  - reason = PR title prefix (`feat` / `fix` / `refactor` / `docs` / `chore` / `perf` / `test` / `ci`, else `other`)
  - bug issue = label `bug`, or title `fix:` / `bug:`
  - bug-fix PR = title `fix:`
  - severity = label `minor` / `normal` / `major`, else unclassified
  - regression = label `regression`, or a bug issue / bug-fix PR whose body matches the
    regression keywords (an estimate, labelled as such in the view)
- **Review comments** = review threads + changes-requested reviews + conversation comments,
  each kept separately.
- **Time metrics** are median and 90th percentile in days, by the month the item closed / merged.

## Not in this PR

- CI failure rate, deploy counts (follow-up).
- Per-repo override of the classification rules.
