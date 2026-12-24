# When a pull request may be merged without asking (#4210)

## Why

A pull request whose review and CI had passed could wait hours for someone to say "merge". `CLAUDE.md` did not say which
ones need that, so an agent asked every time.

## Change

A section in `CLAUDE.md` with the conditions the maintainer chose:

- the reviewed head is the merged head
- CI passed on it, without waiting for Windows and macOS
- no item in the pull request waits for a person's decision
- a release, a data migration, authentication or permissions, and Firestore rules are always asked about

It applies to a pull request the agent opened itself. Someone else's stays theirs to merge.

## How to tell whether it helped

Compare `waitingOfMerged.byTurn.merge` from `/mulmoterminal-repo-report receptron/mulmoterminal` for a period before and
one of the same length after, together with how many merged pull requests needed a fix afterwards.
