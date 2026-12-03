# One git process per status read (#3801, suggestion 2)

#3801: on Windows under load, starting a process is slow (0.6–1.2 s for `git --version`), and the
git-status poll started four or five per worktree per read: `rev-parse --show-toplevel` (the
coalescing key), `symbolic-ref` (and `rev-parse HEAD` when that fails), `status --porcelain` and
`rev-list --left-right --count @{upstream}...HEAD`. The poll's cost there is the number of processes,
not their work.

## Change

`git status --porcelain=v2 --branch` answers all of it in one process: `# branch.head` (the branch,
or `(detached)`), `# branch.ab +A -B` (present only when the upstream resolves), and one line per
entry, exactly the lines `--porcelain` (v1) lists. `server/git/status-v2.ts` reads it (pure);
`readGitStatus` uses it, so a read is two processes: the top-level lookup that keys the coalescing,
and this one.

When that one process fails (a timeout on a stalled machine), the read falls back to the long way,
which is kept as `readGitStatusParts`: it answers what it can (a branch even when `status` times out),
as before.

## Behaviour preservation

`test/server/git/status-v2.spec.ts` builds real repositories from a seed (`STATUS_V2_SEED`): branch
names with slashes and dots, an unborn branch, commits, a tracking branch ahead and behind, a
tracking branch whose remote branch was deleted and pruned, a detached HEAD, edits, staged changes,
deletions, renames, untracked files with spaces and non-ASCII names, a subdirectory as the cwd. It
compares the one-process read with `readGitStatusParts` for each. Swapping ahead and behind, counting
header lines as entries, taking a named-but-unresolvable upstream as an upstream, and keeping a name
on a detached HEAD each fail it (the third only once the deleted remote branch was also pruned
locally, which the generator now does).

## Not here

The other suggestions in #3801: backing off slow reads, a global cap on concurrent git processes,
an event-loop delay metric, and polling off the input loop.
