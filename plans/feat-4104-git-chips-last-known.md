# Remember a repository's git chips in the page (#4104)

## Problem

A cell that moves to another directory (session switch, restore, remount) started its git chips from
nothing: the issue / PR counts waited for `/api/git-remote` and then `/api/forge-counts`, the npm link
waited for `/api/npm-package`, and the branch chip kept the PREVIOUS directory's branch until
`/api/git-status` answered. Nothing was remembered, so coming back to a repository cost the same wait.

## Decisions

- **In memory, per page** (`src/composables/lastKnown.ts`). A reload starts empty; localStorage was
  rejected so a stale answer never outlives the page. Each store is bounded (least recently written
  key dropped).
- **Show the remembered answer for the NEW key at once.** A key never seen shows nothing — never
  another key's answer. Keys follow what each answer belongs to:
  - branch status — the directory key (`useGitStatus`); the next read goes out as before,
  - forge section — the directory (`useForgeSection`, lifted out of `CellPathMenu`); asked on every switch,
  - npm package — the directory (`useNpmPackage`); asked on every switch,
  - issue / PR counts — the repository (`useForgeCounts`). A NEW poll starts from the remembered
    counts and asks at once; a cell joining a poll another cell keeps shares its live counts and schedule.
- **Only real answers are remembered, and only a view's newest one.** An HTTP error, an unreadable
  body or a thrown fetch is never written; an older request finishing last does not overwrite a newer
  one in the same view; `forgetLastKnown()` (run after every spec) also drops writes from requests
  already under way.
- **Counts carry their repository.** `/api/forge-counts` now also answers `repo` (the web URL it
  counted). The page drops counts for any other repository, so numbers are never paired with another
  repository's links, even when a remembered section turns out stale.
- **Which directory a shared poll asks with** is stated as what is permitted: only counts for this
  repository are an answer. Anything else — another repository's, a refusal for a gone directory, a
  failure — passes every cell's copy of that directory over, and the next 30s check asks another member.
  Only a poll's sole directory failing shows nothing until the normal schedule.
- **Turn end refreshes the counts.** `TerminalCell` bumps `turnsEnded` on `CellPathMenu` when a turn
  settles. The request is kept until the cell's directory changes, so it also reaches a poll joined after
  the remote resolves (or is corrected from a remembered one); one asked while a lookup is out runs again
  after it.

## Known limits (accepted in review)

- A server that answers a failure as HTTP 200 with a negative (`npm: null` on a registry timeout,
  `forge: null` when git cannot run, a degraded git status) is remembered as that negative. The next
  visit then waits as it did before this change, and is revalidated.
- Two views of one directory whose reads finish in reverse order can remember the older one until the
  next read.
- The server's short counts cache (`FORGE_COUNTS_TTL_MS`) can still answer a turn-end refresh.
- After a sole directory's lookup fails, counts stay blank until that poll's next scheduled lookup,
  even when another cell joins.
