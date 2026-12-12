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
- **Cached per repository for 5 minutes on the server**, failures included, with in-flight lookups
  shared: several cells on one repository cost one CLI call, and a missing `gh` is not re-spawned
  per cell per poll.
- **The UI polls every 5 minutes while visible** (`usePollWhileVisible`), and on a cwd change,
  through a page-wide cache keyed by directory (an answer reused for 5 minutes, an in-flight
  request shared). Every cell stays mounted — the roster parks the rest — so without it a tick or a
  focus event would cost one request per cell rather than one per directory. Gating on the cell
  being on screen was considered and not done: the cost is already bounded by distinct directories.
- **The forge links are cleared before each `/api/git-remote` lookup**, so counts are never asked
  for (or shown) against the previous directory's links.
  Refreshing on a merge was offered as an alternative; the 5-minute bound covers it without a
  merge signal, so none is wired.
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
