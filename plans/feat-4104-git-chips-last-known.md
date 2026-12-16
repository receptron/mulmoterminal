# Remember a repository's git chips in the page (#4104)

## Problem

A cell that moves to another directory (session switch, restore, remount) starts its git chips from
nothing: the issue / PR counts wait for `/api/git-remote` and then `/api/forge-counts`, the npm link
waits for `/api/npm-package`, and the branch chip keeps the PREVIOUS directory's branch until
`/api/git-status` answers. Nothing is remembered, so coming back to a repository costs the same wait.

## Decisions

- **In memory, per page** (`src/composables/lastKnown.ts`). A reload starts empty; localStorage was
  rejected so a stale answer never outlives the page.
- **Stale-while-revalidate.** On a switch the remembered answer for the NEW key is shown at once and
  the usual request still goes out. A key never seen shows nothing — never another key's answer.
- Keys follow what each answer belongs to:
  - branch status — the directory key (`useGitStatus`),
  - forge section — the directory (`useForgeSection`, lifted out of `CellPathMenu`),
  - issue / PR counts — the repository (`useForgeCounts`, already keyed so),
  - npm package — the directory (`useNpmPackage`).
- Each store is bounded (oldest entry dropped), and every store is emptied after each spec by a
  setup file, since the stores are module state shared across tests.
- **Turn end refreshes the counts too.** `TerminalCell` already re-reads the branch when a turn
  settles; it now also bumps `turnsEnded` on `CellPathMenu`, which re-asks the repository's counts.
  The server's short cache (`FORGE_COUNTS_TTL_MS`) can still answer within its window; not bypassed.
