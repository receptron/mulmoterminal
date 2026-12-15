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
  outside path; `clashingRootFolder` — that head, when the root's listing has a folder of that name.
- `useOpenFile.loadFile` asks it before reading (`clearedToRead`): such a path fails like a failed
  read, with a message naming both, so this open reads, shows and saves nothing. The root is listed
  only for a path with a clashable head. A listing that fails refuses the open too (it cannot tell),
  and if the pane moved meanwhile — another root, another machine, or the read no longer wanted —
  the read is dropped unsent (checked again with no await before the read builds its URL).
- A refused open records `refusedPath`, and the tab strip keeps that tab in front rather than
  dropping it as missing (`showFront`), so a restore or a closed neighbour does not silently forget
  it; the reason stays on screen and choosing the tab tries again. A real read failure still drops it.
  Only the latest open may drop a tab: an attempt overtaken by another open (the user chose another
  tab meanwhile) decides nothing. Tearing the pane down or closing the file clears a refusal, so it
  does not follow the pane to another root.
- `~\` counts as the home spelling too: the server expands it on every platform.
- Leaving a file whose save only reached the backup keeps it unsaved until the next file lands
  (`flush(ctx, true)` on departure), and a conflict is cleared only when a read is adopted, so a
  refused open leaves the file being left exactly as it was. (This also closes #4085's first item.)
- When the newest open is called off by its tab closing and the front tab is not on screen, the
  front tab is read again (`frontLeftUnread`), so a closed newer choice does not leave a blank pane.
- `outsideFile.ambiguous` and `outsideFile.unchecked` in all five locales.

## Not here

- Opening files under such a folder at all (they stay unopenable while the folder exists).
- A path opened before the folder was created is not re-checked until it is read again.
- Tree expand, rename, trash, new file, folder view, gallery and reveal do not go through `load`
  and can still reach the home directory when the pane's root holds a literal `~`: #4089.

## Verified

- `test/src/components/outsideSpellingClash.spec.ts`: heads and near-misses (`/~/a.md`, `~a/b.md`,
  `docs/~/a.md`, `./~/a.md`, `CD:/a.md`), a file named `~`, case of the drive letter.
- `test/src/composables/clashingOutsideSpelling.spec.ts` on the real loader: refused with a root
  `~` or `C:` folder and no read made; opened from home without one; refused with no read when the
  listing fails; no read when the root, the machine or the caller's want changed during the listing;
  the listing goes to the pane's machine; a forced re-read and a media file refused alike; no listing
  for `/…` or in-root paths. The two first refusal tests fail on `origin/main`.
- Breaks, each turning a test red: no refusal call; failing open; listing for every path; each of the
  root / machine / want checks removed; listing on the local machine; skipping media.
