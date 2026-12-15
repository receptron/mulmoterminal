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
- `useOpenFile.loadFile` asks it before reading (`refuseClashingSpelling`): such a path fails like a
  failed read, with a message naming both, so nothing is read, shown, or later saved. The root is
  listed only for a path with a clashable head; a listing that fails does not block the open.
- `outsideFile.ambiguous` in all five locales.

## Not here

- Opening files under such a folder at all (they stay unopenable while the folder exists).
- A path opened before the folder was created is not re-checked until it is read again.

## Verified

- `test/src/components/outsideSpellingClash.spec.ts`: heads and near-misses (`/~/a.md`, `~a/b.md`,
  `docs/~/a.md`, `./~/a.md`, `CD:/a.md`), a file named `~`, case of the drive letter.
- `test/src/composables/clashingOutsideSpelling.spec.ts` on the real loader: refused with a root
  `~` or `C:` folder and no read made; opened from home without one; opened when the listing fails;
  no listing for `/…` or in-root paths. The two refusal tests fail on `origin/main`.
- Breaks, each turning a test red: no refusal call; failing closed on a listing error; listing for
  every path.
