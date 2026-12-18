# perf: read a skills root's entries in parallel (#4136)

## Problem

`GET /api/skills` is the slowest of the lists a cell header reads. `discoverSkills` reads the user
and project skills roots, and `collectSkills` walks each root's entries one at a time: `stat` the
entry, then read its `SKILL.md`, then the next. On a user root of a few dozen skills that serial
walk is nearly the whole request; the settings files `hiddenSkills` reads cost almost nothing.

## Change

`collectSkills` reads every entry of a root in parallel and keeps `readdir`'s order. The per-entry
rule (safe slug, a directory after following symlinks, a `SKILL.md` with a description) moves
unchanged into `readSkillEntry`.

The parallel reads go through one module-level `concurrencyLimit` shared by every scan in the
process. Each read holds a file descriptor, and a read refused with `EMFILE` is indistinguishable
from "not a skill", so an unbounded fan-out silently dropped skills: under a low descriptor limit on
Node 24.15, one large root and overlapping scans both returned fewer skills than exist, while the
serial code and the capped code returned all of them. A per-root cap would multiply across callers,
so the ceiling is shared. Each root also queues at most that many reads at a time (`mapConcurrent`),
so a large root cannot fill the shared queue ahead of another scan. `discoverSkills`, the remote-host `listSkills` and the skill
catalog all go through `collectSkills`, so all three get faster.

## Not done: a cache

The issue proposed caching the result and rebuilding when an mtime changed. Measured on the same
machine, reading the entries in parallel removes nearly all of the cost; what is left is about what
the cache's own validation would spend, since a `SKILL.md` edit does not change its directory's
mtime and so every file would still be `stat`ed. A cache would add a way to serve a stale skill
list for almost no gain, so it is left out. To re-measure: run `collectSkills` on `~/.claude/skills`
before and after this change with a small `tsx` timing script.

## Behaviour preservation

Proved by running the old `collectSkills` beside the new one over generated roots (several seeds,
covering non-slug names, files, empty directories, `SKILL.md` as a directory, symlinks to
directories, broken symlinks, unreadable `SKILL.md`, and frontmatter variants), comparing whole
results and counting how often each kind of entry was generated. The generator and the property —
"equals a one-at-a-time read in `readdir` order" — stay as a spec in
`server/backends/remoteHost/skills.spec.ts`, which also pins a fixed root holding one entry of each
kind and asserts the generated roots actually produce skills. `skills-concurrency.spec.ts` checks
that a root's reads overlap, that overlapping scans never exceed the shared ceiling, and that a
small scan is not held behind a large root's whole backlog.
