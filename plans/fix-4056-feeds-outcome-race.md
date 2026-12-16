# fix #4056: overlapping feed refresh outcomes for one collection

## The defect

A hidden collection refresh registers the feeds engine's completion callback
(`server/backends/feeds/feeds-worker.ts`). That callback, inside `@mulmoclaude/core`, reads the
collection's feed state, then writes back a failure count and possibly a "refresh failed" bell. Two
refreshes of one collection can be outstanding at once, so when both ended together each read the
same state: the count went up by one instead of two and two bells were raised.

## Where it was fixed

In `@mulmoclaude/core`, where the read-modify-write lives, so MulmoClaude gets it too
(receptron/mulmoclaude#3851, released as 7.13.5). Dispatch stamps and completion outcomes for one
collection now update its state one at a time, in-process; reproduced and covered by tests there.

## This repo

Raise `@mulmoclaude/core` to `^7.13.5`. No code here changes: `feeds-worker.ts` still hands the
engine's `onComplete` to `registerClaudeCompletionHook`, and the queue is inside that callback.
The failed-worker mark that `reap` reads stays synchronous, as the issue asked.
