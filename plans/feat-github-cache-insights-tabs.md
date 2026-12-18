# GitHub view: a way back from insights, per-repo insights tabs, and a cache (#4138)

Three independent changes, one PR each, in this order.

## 1. A way back from insights to the PR/issue list

The board has a button back to the list (`GithubBoardOverlay` → `githubGotoIndex`); the insights
picker and dashboard do not, and the dashboard's back arrow goes to the picker. Both insights headers
get a text button to `/github`, beside Close, the way the board's sits. The origin recorded in history
state rides forward, so Close on the list still returns to where GitHub was first opened.

## 2. One tab per repository's insights

`screenTabsModel.ts` maps every GitHub route to the single `prs` tab. `githubInsightsRepo` becomes an
item route: its item is `{ slug: "owner/repo", project: null }`, so it opens a tab after the GitHub tab
the way a collection opens after the collections tab. The slug is already the label, so no list read is
needed (`LIST_FIELD` has no `prs` entry and `planReads` skips it).

## 3. Show the last answer at once

In memory for the page's life, through `lastKnown.ts`:

- the PR/issue list, the board and the insights picker show the last answer at once and read again
  behind it (the loading placeholder only before the first answer);
- the insights dashboard shows the report the page last had for that repo at once, and skips the
  automatic sync when the stored report was synced within a fixed window; Refresh still syncs.
