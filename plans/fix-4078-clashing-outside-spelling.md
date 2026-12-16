# fix: refuse a path a root folder named `~` or `C:` could also mean (#4078 item 2)

## Problem

A file outside the pane's root is spelled `/…`, `~/…` or `C:/…`, decided by shape
(`isOutsidePath`). A folder at the root named `~` (or `C:` on a POSIX machine) makes its own files
read the same way: `~/a.md` is sent as `cwd=~&path=a.md`, so the pane reads — and a later save
writes — the home directory's `a.md` instead of the project's. The server also expands a leading
`~` (or `~\`) in `path`, so a path under the root that starts with `~` reaches the home directory too.

## Decision

Option A (spell such in-root paths `./~/a.md` at every producer) was chosen first, then measured:
about twenty producers with no shared helper, normalisers that strip `./` again, server-side keys
and the page preview URL. The user chose to ship only a guard against reading or writing the wrong
file.

The guard was first built in the client: list the root before opening, refuse on a clash. Six
review rounds kept finding new races, all from the network wait that check added to the open path
(forced reloads, conflict Reload, startup restore, a save during the wait, tab pruning). The user
then chose to guard on the server instead.

## Change

- `browseQuery` — already the one place that rebases an outside path for read, write, version,
  backup and the rendered Previews — also sends the pane's root as `within` (`""` for the server's
  default).
- `server/files/ambiguousSpelling.ts` (pure, disk injected): `ambiguousRootEntry` names the root
  entry a request could also mean:
  - a rebased outside file (`cwd=~/…` or `cwd=C:/…` with `within`, resolved the way the list route
    resolves a cwd; an absolute root that is no longer a folder refuses, and one that can be
    stat'ed but not listed refuses through the unknown entry): a folder at that root named like the head, or (POSIX) any leading run of the
    path's segments spelled with backslashes — a folder when more follows, any entry when it is
    the whole path — since a producer may have folded such a name to slashes. A name too long to
    exist counts as absent; on Windows, where `\` separates paths, no backslash spelling is checked;
  - a path under the root starting with `~`, `~/` or `~\`: a folder `~` at the root, or an entry
    spelled exactly like the first segment.
- `containedUnder` in `files-browse.ts`, the gate the browse read and write routes pass, answers
  such a request `422` with `ambiguousWith` before touching any file. An entry whose state cannot be
  told (no permission, an I/O error) counts as possibly there. The backup routes skip this check:
  they keep a copy and touch neither file, and an edit that can no longer be saved must still bank.
- The pane maps that field to `outsideFile.ambiguous` (all five locales) for text and media.
  A refused open is an ordinary failed read, so no client timing changes.

## Not here

- Opening files under such a folder at all (they stay unopenable while the folder exists).
- `/api/files/raw` (gallery, media bytes) does not pass `containedUnder`: it is read-only.
- Tree rename / trash / new file go through `files-tree-routes.ts`, not `containedUnder`, and are
  unchanged (#4089).
- Paths a producer rewrites before the pane sees them (#4092): a terminal link opened in Files,
  which arrives with `~/` as its root and so carries no `within`; and a POSIX name whose backslash
  spelling a producer folds lossily (`~\.\a.md`, `~\d\..\a.md`, a doubled backslash). Closing
  these means changing each producer, which is the scope option A was set aside for.
- HTML page tabs and grants, which use their own routes.

## Verified

- `test/server/files/ambiguousSpelling.spec.ts`: each clash shape and its near-misses.
- `test/server/files/files-browse-ambiguous.spec.ts`: real temp project with a `~` folder; text,
  version, list and write refused, while a backup is still stored; nothing created in the home
  directory; a relative root checks the workspace; a root that is gone refuses; a deep path under a
  scratch HOME whose fold is too long for a name is served; ordinary files and a root without the
  folder unaffected.
- `test/src/composables/ambiguousSpellingRefusal.spec.ts`: the pane names the file and opens nothing,
  and every request it sent carries `within`.
- Each part removed in turn turns a test red (listed in the PR).
