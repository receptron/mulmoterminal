# feat: open issue / PR counts beside the cell's path (#4008)

## What the user sees

On a cell's path row (the `CellPathMenu` trigger), two small chips follow the path when the
directory's `origin` is on GitHub or GitLab: the issue glyph with the number of open issues, and the
pull-request glyph with the number of open pull requests (merge requests on GitLab). Clicking one
opens that page on the forge. Nothing is shown when the directory has no supported remote, the CLI
is missing or not logged in, or the lookup fails.

## Decisions

- **All open items of the repository**, not the user's own (maintainer's choice).
- **One GraphQL query per repository** through the CLI this app already delegates to
  (`gh api graphql` / `glab api graphql`): one call answers both counts, and the list endpoints the
  board uses are capped (`ISSUE_LIMIT`, `PR_LIMIT`) so they cannot count.
  GitHub's `issues` connection excludes pull requests; GitLab's `count` is the full total.
- **`POST /api/forge-counts { path }` -> `{ counts: { issues, pullRequests } | null }`.** POST with
  `resolveDirRequest`, like `/api/git-remote`: the same local-only directory rule.
- **One poll per repository for the whole page** (`useForgeCounts`), shared by every cell showing
  it. Every cell stays mounted — the roster parks the rest — so a timer per cell would cost a
  request per cell. The poll asks again once its last answer is `FORGE_COUNTS_POLL_MS` old (checked
  every `FORGE_COUNTS_CHECK_MS`, only while the tab is visible), so the counts shown are at most
  that plus the check interval old. A failed lookup hides the counts until one succeeds.
  Keying by repository, not directory, is also what keeps a number beside its own repository's
  link. Gating on a cell being on screen was considered and not done: the cost is already one
  request per repository.
- **The server caches per repository for a minute**, failures included, with in-flight lookups
  shared: enough to collapse several tabs or a reload, and short of the page's poll so a poll is
  never answered with the previous poll's numbers (a spec pins the two together).
- **The forge links are cleared before each `/api/git-remote` lookup**, so counts are never asked
  for (or shown) against the previous directory's links.
- **GitLab's chips use Material Symbols** (`adjust`, `merge`); GitHub's Octicons are for GitHub.
- **Never forwarded to a remote host** — a remote cell's path is a plain button, not this menu.

## Files

- `common/forgeCounts.ts` — wire type + guard.
- `server/git/forge-counts-query.ts` — pure: argv builders and response parsers per forge.
- `server/git/forge-counts.ts` — the cached reader and the route.
- `src/components/forgeLinks.ts` — which forge link a count opens.
- `src/composables/useForgeCounts.ts`, `src/components/CellPathMenu.vue` — fetch and render.
- Locales (`fileLinks/*`), README API table, the remote-route census list.

## Verification

- Specs for the parsers (normal and malformed), argv, the cache (TTL, sharing, failure caching), the
  route (guard, null on failure) and the chips in `CellPathMenu`.
- The two GraphQL queries were run against a real GitHub and GitLab project before writing.
- The running app, on a scratch HOME, showing the chips on a cell in this repository.
