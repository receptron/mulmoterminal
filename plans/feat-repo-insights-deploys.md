# feat: deploy counts in repository insights (#4124)

The second part of #4124, after the dashboard (#4125). CI failure rate is the third, in its own PR:
it needs a day-by-day walk of Actions runs and a store of its own, and can be reverted apart.

## Rule (decided with the user)

Deploys are counted from the FIRST source the repository has:

1. npm publishes — the root `package.json` names a publishable package (`publishableNameOf`), and
   the registry's document for it names this repository (`repositoryIdOf`). A name alone could be
   a stranger's package.
2. GitHub releases, drafts left out (prereleases count).
3. Tags — an annotated tag dated by its tagger, a lightweight one by its commit.
4. Otherwise none.

GitHub "deployments" are not counted: on the repos looked at they are the docs site.

A source that FAILS ends the chain with an error and the previous deploys are kept: falling
through would silently recount a package's deploys as its tags during a registry outage.

## Shape

- `server/git/insights-deploys-parse.ts` — pure: package name, packument dates (repo-checked),
  timestamps from `--jq` lines.
- `server/git/insights-deploys.ts` — the four sources behind `DeploySources`, and `readDeploys`.
- Sync: read whole on every sync (one npm request or a few `gh` pages), after issues and PRs, in
  the same commit. `storeAfter` keeps the old deploys when the read failed; `syncedAt` moves only
  when everything was read.
- Store: `deploys: { source, name, at[] } | null`, defaulted so a store written before reads.
  No version bump, so no full re-read of issues and PRs.
- Report: `deploys` per month and in totals, `deploySource`, `deployName`. View: a tile saying the
  source, and a monthly bar chart whose note states the rule.
