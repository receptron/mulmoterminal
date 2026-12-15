# fix: do not open a path a root folder named `~` or `C:` could also mean (#4078 item 2)

## Problem

A file outside the pane's root is spelled `/…`, `~/…` or `C:/…`, decided by shape
(`isOutsidePath`). A folder at the root named `~` (or `C:` on a POSIX machine) makes its own files
read the same way: `~/a.md` is sent as `cwd=~&path=a.md`, so the pane reads — and a later save
writes — the home directory's `a.md` instead of the project's.

## Decision

Option A (spell such in-root paths `./~/a.md` at every producer) was chosen first, then measured:
about twenty producers with no shared helper, normalisers that strip `./` again, server-side keys
(git status, search) and the page preview URL (`/./` is folded by the browser). The user chose to
ship only the guard against reading or writing the wrong file now; full support for such folders
is left for later.

## Change

- `src/components/outsideSpellingClash.ts` (pure): `clashableHead` — the `~` / drive head of an
  outside path, and `~` for a leading `~\` (the server expands that too, on every platform);
  `clashingRootFolder` — the root entry that makes the spelling ambiguous: a folder named like the
  head, or, for `~\a.md`, an entry spelled exactly that way.
- `useOpenFile.loadFile` asks it **before leaving the file on screen** (`clearanceOf`), and only for
  a path with a clashable head. A refused open (a clash, or a root that could not be listed to tell)
  calls off any read still out and reports why (`stopsHere`), and touches nothing else: the file on
  screen keeps its buffer, unsaved state, conflict, Preview and scroll. If the pane moved while the
  root was listed — another root, another machine, a newer open, or the caller no longer wanting it —
  the open ends silently. The read itself is dropped if the root or machine changed while the file
  being left was saved (`readOn`).
- A refused open records `refusedPath`, and the tab strip keeps that tab in front rather than
  dropping it as missing (`showFront`), so a restore or a closed neighbour does not silently forget
  it; the reason stays on screen and choosing the tab tries again. A real read failure still drops it.
  Tearing the pane down or closing the file clears a refusal.
- `outsideFile.ambiguous` and `outsideFile.unchecked` in all five locales.

Review rounds 3 and 4 patched the tab strip for an open overtaken by a newer one, and the departure
save for a refused open. Both came from refusing AFTER the file on screen was left. Round 5 moved the
check before leaving and dropped those patches: the overtaken-open race predates this change and is
#4085's third item.

## Not here

- Opening files under such a folder at all (they stay unopenable while the folder exists).
- A path opened before the folder was created is not re-checked until it is read again.
- Tree expand, rename, trash, new file, folder view, gallery and reveal do not go through `load`
  and can still reach the home directory when the pane's root holds a literal `~`: #4089.

## Verified

- `test/src/components/outsideSpellingClash.spec.ts`: heads and near-misses (`/~/a.md`, `~a/b.md`,
  `docs/~/a.md`, `./~/a.md`, `CD:/a.md`), `~\` heads, a file named `~`, a root entry spelled
  `~\a.md`, case of the drive letter.
- `test/src/composables/clashingOutsideSpelling.spec.ts` on the real loader, and the tab strip.
- Every guard part was removed in turn, and each removal turns a test red; the PR lists them.
